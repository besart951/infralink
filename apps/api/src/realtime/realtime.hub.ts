import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { ClientMessage, LiveEvent, Member, ServerMessage, Viewer } from "@infralink/domain";
import { canSeeEvent, COMPANY_TYPES, isOneOf } from "@infralink/domain";
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from "@nestjs/common";
import { Injectable, Logger } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { AuthService } from "@thallesp/nestjs-better-auth";
import { fromNodeHeaders } from "better-auth/node";
import { sql } from "drizzle-orm";
import pg from "pg";
import { z } from "zod";
import type { RawData, WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { AppSettings } from "../config/app-settings.ts";
import { eventsSince, recordLiveEvent } from "../db/change-log.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantTransaction } from "../db/tenant-transactions.ts";
import { cabinetVisibility, visibilityOfFieldDevice } from "../db/visibility.ts";
import { AccountRepository } from "../tenancy/account.repository.ts";
import { LockRepository } from "./lock.repository.ts";
import { parseClientMessage, toLiveEvent } from "./realtime.messages.ts";
import { RealtimeRepository } from "./realtime.repository.ts";

const REALTIME_PATH = "/realtime";
const EVENT_CHANNEL = "domain_event";
const PRESENCE_CHANNEL = "presence";
const PAGE = 500;
/** Mehr verpasste Ereignisse holt der Client nicht nach, er lädt die Ansicht neu (ADR 0001 Abschnitt 5). */
const MAX_RESUME = 2000;
const SWEEP_MS = 15_000;
const PING_MS = 30_000;
const RETRY_MS = 200;
const RECONNECT_MS = 2000;
/** Ereignisse, nach denen sich der Sichtbereich eines Kontos ändern kann. */
const SCOPE_ENTITIES = new Set(["project", "project_member", "tenant_member", "company"]);

type Connection = {
  readonly id: string;
  readonly socket: WebSocket;
  readonly tenantId: string;
  readonly userId: string;
  member: Member;
  viewer: Viewer;
  /** Letztes Ereignis, das diese Verbindung kennt (geliefert oder für sie unsichtbar). */
  lastSeq: number;
  controllerId: string | null;
  alive: boolean;
};

type Authenticated = {
  readonly tenantId: string;
  readonly userId: string;
  readonly member: Member;
};

type Rejection = { readonly status: 401 | 403 | 400; readonly text: string };

/**
 * WebSocket für Live-Updates, Sperre und Präsenz (ADR 0001 Abschnitt 5, ADR 0004). Eine Verbindung pro Tab,
 * angemeldet über die Sitzung von Better Auth und geprüft auf Mitgliedschaft im Mandanten. Ereignisse kommen per
 * `LISTEN/NOTIFY` aus der Outbox und gehen nur an Konten, die das Objekt sehen dürfen (FA-707, T-14).
 */
@Injectable()
export class RealtimeHub implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger("Realtime");
  private readonly connections = new Map<string, Connection>();
  /** Bis wohin diese Instanz die Ereignisse eines Mandanten verteilt hat. */
  private readonly cursors = new Map<string, number>();
  private readonly draining = new Map<string, Promise<void>>();
  private readonly redrain = new Set<string>();
  private server: WebSocketServer | undefined;
  private listener: pg.Client | undefined;
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly auth: AuthService,
    private readonly settings: AppSettings,
    private readonly database: DatabaseClient,
    private readonly accounts: AccountRepository,
    private readonly realtime: RealtimeRepository,
    private readonly locks: LockRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const httpServer: unknown = this.adapterHost.httpAdapter.getHttpServer();
    if (!isUpgradeEmitter(httpServer)) {
      return;
    }
    this.server = new WebSocketServer({ noServer: true });
    httpServer.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      this.upgrade(request, socket, head);
    });
    // Ohne Datenbank (z. B. OpenAPI-Export) startet die App trotzdem; LISTEN versucht es weiter.
    void this.reconnectListener(false);
    this.timers = [
      setInterval(() => void this.sweep(), SWEEP_MS),
      setInterval(() => this.ping(), PING_MS),
    ];
  }

  /** Vor dem Schliessen des HTTP-Servers: offene WebSockets hielten ihn sonst offen. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    clearTimeout(this.retry);
    for (const connection of this.connections.values()) {
      connection.socket.terminate();
    }
    await Promise.allSettled([...this.connections.values()].map(async (c) => this.close(c)));
    this.server?.close();
    await this.listener?.end().catch(() => undefined);
  }

  // ── Verbindungsaufbau ────────────────────────────────────────────────────

  private upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== REALTIME_PATH || this.server === undefined) {
      socket.destroy();
      return;
    }
    const server = this.server;
    void this.authenticate(request, url).then(
      (result) => {
        if ("status" in result) {
          socket.end(`HTTP/1.1 ${result.status} ${result.text}\r\nConnection: close\r\n\r\n`);
          return;
        }
        server.handleUpgrade(request, socket, head, (ws) => void this.open(ws, result));
      },
      (error: unknown) => {
        this.logger.error("Anmeldung der Live-Verbindung fehlgeschlagen", error);
        socket.end("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
      },
    );
  }

  private async authenticate(
    request: IncomingMessage,
    url: URL,
  ): Promise<Authenticated | Rejection> {
    // Schutz gegen Cross-Site WebSocket Hijacking: das Sitzungs-Cookie gilt nur von der eigenen Oberfläche.
    if (request.headers.origin !== this.settings.webOrigin) {
      return { status: 403, text: "Forbidden" };
    }
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    const userId = session?.user.id;
    if (userId === undefined) {
      return { status: 401, text: "Unauthorized" };
    }
    const tenantId = url.searchParams.get("tenant");
    if (tenantId === null) {
      return { status: 400, text: "Bad Request" };
    }
    const memberships = await this.accounts.tenantsOf(this.database.db, userId);
    const membership = memberships.find((entry) => entry.tenantId === tenantId);
    if (membership === undefined || !isOneOf(COMPANY_TYPES, membership.companyType)) {
      return { status: 403, text: "Forbidden" };
    }
    return {
      tenantId,
      userId,
      member: {
        userId,
        companyId: membership.companyId,
        companyType: membership.companyType,
        isAdmin: membership.isAdmin,
      },
    };
  }

  private async open(socket: WebSocket, who: Authenticated): Promise<void> {
    const { viewer, latest } = await this.inTenant(who.tenantId, async (tx) => ({
      viewer: await this.viewerOf(tx, who.member),
      latest: await this.realtime.latestSeq(tx),
    }));
    if (!this.cursors.has(who.tenantId)) {
      this.cursors.set(who.tenantId, latest);
    }
    const connection: Connection = {
      id: randomUUID(),
      socket,
      tenantId: who.tenantId,
      userId: who.userId,
      member: who.member,
      viewer,
      lastSeq: this.cursors.get(who.tenantId) ?? latest,
      controllerId: null,
      alive: true,
    };
    this.connections.set(connection.id, connection);
    socket.on("pong", () => {
      connection.alive = true;
    });
    socket.on("message", (data: RawData) => void this.receive(connection, data));
    socket.on("close", () => void this.close(connection));
    socket.on("error", () => socket.terminate());
    this.send(connection, { type: "ready", seq: connection.lastSeq, userId: who.userId });
  }

  private async close(connection: Connection): Promise<void> {
    if (!this.connections.delete(connection.id)) {
      return;
    }
    try {
      // Verbindungsende gibt Sperren frei (Tab geschlossen, FA-706) und beendet die Präsenz.
      const controllerId = await this.inTenant(connection.tenantId, async (tx) => {
        await this.releaseLocks(tx, connection, undefined);
        return this.realtime.removePresence(tx, connection.id);
      });
      if (controllerId !== null) {
        await this.notifyPresence(connection.tenantId, [controllerId]);
      }
    } catch (error: unknown) {
      this.logger.warn(`Aufräumen der Verbindung fehlgeschlagen: ${String(error)}`);
    }
  }

  // ── Nachrichten vom Client ───────────────────────────────────────────────

  private async receive(connection: Connection, data: RawData): Promise<void> {
    const message = parseClientMessage(rawText(data));
    if (message === undefined) {
      this.send(connection, { type: "error", code: "INVALID", message: "Unbekannte Nachricht." });
      return;
    }
    try {
      await this.handle(connection, message);
    } catch (error: unknown) {
      this.logger.error("Live-Nachricht fehlgeschlagen", error);
      this.send(connection, { type: "error", code: "FAILED", message: "Bitte erneut versuchen." });
    }
  }

  private async handle(connection: Connection, message: ClientMessage): Promise<void> {
    switch (message.type) {
      case "resume":
        await this.resume(connection, message.afterSeq);
        return;
      case "view":
        await this.view(connection, message.controllerId, message.fieldDeviceId);
        return;
      case "lock":
        await this.lock(connection, message.fieldDeviceId);
        return;
      case "heartbeat":
        await this.heartbeat(connection, message.fieldDeviceId);
        return;
      case "unlock":
        await this.inTenant(connection.tenantId, (tx) =>
          this.releaseLocks(tx, connection, message.fieldDeviceId),
        );
        return;
      default: {
        const unknown: never = message;
        return unknown;
      }
    }
  }

  /** Verpasste Ereignisse nach einem Unterbruch (FA-707); bei zu grosser Lücke neu laden. */
  private async resume(connection: Connection, afterSeq: number): Promise<void> {
    const upTo = connection.lastSeq;
    if (afterSeq >= upTo) {
      return;
    }
    const missed: Array<LiveEvent> = [];
    let cursor = afterSeq;
    let reset = false;
    await this.inTenant(connection.tenantId, async (tx) => {
      while (cursor < upTo) {
        const batch = await eventsSince(tx, cursor, PAGE);
        if (batch.resetRequired || missed.length >= MAX_RESUME) {
          reset = true;
          return;
        }
        const relevant = batch.events.filter((row) => row.seq <= upTo);
        missed.push(...relevant.map(toLiveEvent));
        const last = batch.events.at(-1)?.seq;
        if (last === undefined || relevant.length < batch.events.length) {
          return;
        }
        cursor = last;
      }
    });
    if (reset) {
      this.send(connection, { type: "reset", seq: upTo });
      return;
    }
    for (const event of missed) {
      if (canSeeEvent(connection.viewer, event.visibility)) {
        this.send(connection, { type: "event", event });
      }
    }
  }

  private async view(
    connection: Connection,
    controllerId: string | null,
    fieldDeviceId: string | null,
  ): Promise<void> {
    const previous = await this.inTenant(connection.tenantId, async (tx) => {
      const allowed =
        controllerId === null ||
        ((await this.canSeeController(tx, connection, controllerId)) &&
          (fieldDeviceId === null ||
            (await this.realtime.controllerOfDevice(tx, fieldDeviceId)) === controllerId));
      if (!allowed) {
        return undefined;
      }
      return this.realtime.setPresence(tx, {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        userId: connection.userId,
        controllerId,
        fieldDeviceId: controllerId === null ? null : fieldDeviceId,
      });
    });
    if (previous === undefined) {
      this.send(connection, { type: "error", code: "FORBIDDEN", message: "Kein Zugriff." });
      return;
    }
    connection.controllerId = controllerId;
    await this.notifyPresence(
      connection.tenantId,
      [previous, controllerId].flatMap((id) => (id === null ? [] : [id])),
    );
  }

  private async lock(connection: Connection, fieldDeviceId: string): Promise<void> {
    const result = await this.inTenant(connection.tenantId, async (tx) => {
      const controllerId = await this.realtime.controllerOfDevice(tx, fieldDeviceId);
      if (
        controllerId === undefined ||
        !(await this.canSeeController(tx, connection, controllerId))
      ) {
        return undefined;
      }
      const acquired = await this.locks.acquire(tx, this.lockKey(connection, fieldDeviceId));
      if (acquired.ok && acquired.changed) {
        await recordLiveEvent(tx, {
          tenantId: connection.tenantId,
          actorId: connection.userId,
          visibility: cabinetVisibility(
            (await this.realtime.cabinetOfController(tx, controllerId)) ?? "",
          ),
          entity: "field_device_lock",
          entityId: fieldDeviceId,
          operation: "create",
        });
      }
      return acquired;
    });
    if (result === undefined) {
      this.send(connection, { type: "error", code: "FORBIDDEN", message: "Kein Zugriff." });
      return;
    }
    this.send(connection, {
      type: "lock-result",
      fieldDeviceId,
      ok: result.ok,
      holder: result.holder,
    });
  }

  private async heartbeat(connection: Connection, fieldDeviceId: string): Promise<void> {
    const kept = await this.inTenant(connection.tenantId, async (tx) => {
      await this.realtime.touchPresence(tx, connection.id);
      return this.locks.heartbeat(tx, this.lockKey(connection, fieldDeviceId));
    });
    if (!kept) {
      // Sperre abgelaufen oder von jemand anderem übernommen: der Client holt sie neu oder zeigt «wird bearbeitet».
      await this.lock(connection, fieldDeviceId);
    }
  }

  private async releaseLocks(
    tx: TenantTx,
    connection: Connection,
    fieldDeviceId: string | undefined,
  ): Promise<void> {
    const released = await this.locks.release(tx, connection.id, fieldDeviceId);
    for (const id of released) {
      await recordLiveEvent(tx, {
        tenantId: connection.tenantId,
        actorId: connection.userId,
        visibility: await visibilityOfFieldDevice(tx, id),
        entity: "field_device_lock",
        entityId: id,
        operation: "delete",
      });
    }
  }

  // ── Verteilung über LISTEN/NOTIFY ────────────────────────────────────────

  private async listen(): Promise<void> {
    if (this.stopped) {
      return;
    }
    const client = new pg.Client({ connectionString: this.settings.databaseUrl });
    client.on("notification", (message) => this.notified(message.channel, message.payload));
    client.on("error", (error) => {
      this.logger.warn(`LISTEN-Verbindung getrennt: ${error.message}`);
      void client.end().catch(() => undefined);
      if (this.listener === client) {
        this.listener = undefined;
        this.retry = setTimeout(() => void this.reconnectListener(), RECONNECT_MS);
      }
    });
    await client.connect();
    await client.query(`LISTEN ${EVENT_CHANNEL}`);
    await client.query(`LISTEN ${PRESENCE_CHANNEL}`);
    this.listener = client;
  }

  private async reconnectListener(log = true): Promise<void> {
    if (this.stopped) {
      return;
    }
    try {
      await this.listen();
      // Während der Trennung können Benachrichtigungen verloren gegangen sein.
      for (const tenantId of this.cursors.keys()) {
        this.drain(tenantId);
      }
    } catch (error: unknown) {
      if (log) {
        this.logger.warn(`LISTEN fehlgeschlagen: ${String(error)}`);
      }
      this.retry = setTimeout(() => void this.reconnectListener(), RECONNECT_MS);
    }
  }

  private notified(channel: string, payload: string | undefined): void {
    const data = parsePayload(payload);
    const tenantId = data?.tenantId;
    if (tenantId === undefined || !this.cursors.has(tenantId)) {
      return;
    }
    if (channel === EVENT_CHANNEL) {
      this.drain(tenantId);
    } else if (channel === PRESENCE_CHANNEL) {
      void this.pushPresence(tenantId, data?.controllerIds ?? []);
    }
  }

  /** Neue Ereignisse eines Mandanten verteilen; parallele Aufrufe laufen einmal nach. */
  private drain(tenantId: string): void {
    if (this.draining.has(tenantId)) {
      this.redrain.add(tenantId);
      return;
    }
    const run = this.deliver(tenantId)
      .catch((error: unknown) => this.logger.error("Verteilen fehlgeschlagen", error))
      .finally(() => {
        this.draining.delete(tenantId);
        if (this.redrain.delete(tenantId)) {
          this.drain(tenantId);
        }
      });
    this.draining.set(tenantId, run);
  }

  private async deliver(tenantId: string): Promise<void> {
    let pending = true;
    while (pending) {
      const cursor = this.cursors.get(tenantId) ?? 0;
      const batch = await this.inTenant(tenantId, (tx) => eventsSince(tx, cursor, PAGE));
      if (batch.resetRequired) {
        this.cursors.set(
          tenantId,
          await this.inTenant(tenantId, (tx) => this.realtime.latestSeq(tx)),
        );
        return;
      }
      for (const row of batch.events) {
        const event = toLiveEvent(row);
        if (SCOPE_ENTITIES.has(event.entity)) {
          await this.refreshViewers(tenantId);
        }
        this.broadcast(tenantId, event);
        this.cursors.set(tenantId, event.seq);
      }
      if (batch.events.length === PAGE) {
        continue;
      }
      pending = batch.pending;
      if (pending) {
        // Ältere Transaktionen laufen noch; gleich nochmals fragen statt auf das nächste NOTIFY zu warten.
        await new Promise((resolve) => {
          setTimeout(resolve, RETRY_MS);
        });
      }
    }
  }

  private broadcast(tenantId: string, event: LiveEvent): void {
    for (const connection of this.connections.values()) {
      if (connection.tenantId !== tenantId || event.seq <= connection.lastSeq) {
        continue;
      }
      connection.lastSeq = event.seq;
      if (canSeeEvent(connection.viewer, event.visibility)) {
        this.send(connection, { type: "event", event });
      }
    }
  }

  private async refreshViewers(tenantId: string): Promise<void> {
    const affected = [...this.connections.values()].filter((c) => c.tenantId === tenantId);
    for (const connection of affected) {
      const memberships = await this.accounts.tenantsOf(this.database.db, connection.userId);
      const membership = memberships.find((entry) => entry.tenantId === tenantId);
      if (membership === undefined || !isOneOf(COMPANY_TYPES, membership.companyType)) {
        // Mitgliedschaft entzogen: Verbindung beenden.
        connection.socket.close(4403, "Kein Zugriff mehr");
        continue;
      }
      connection.member = {
        userId: connection.userId,
        companyId: membership.companyId,
        companyType: membership.companyType,
        isAdmin: membership.isAdmin,
      };
      connection.viewer = await this.inTenant(tenantId, (tx) =>
        this.viewerOf(tx, connection.member),
      );
    }
  }

  // ── Präsenz ──────────────────────────────────────────────────────────────

  private async notifyPresence(
    tenantId: string,
    controllerIds: ReadonlyArray<string>,
  ): Promise<void> {
    if (controllerIds.length === 0) {
      return;
    }
    await this.database.db.execute(
      sqlNotify(PRESENCE_CHANNEL, JSON.stringify({ tenantId, controllerIds })),
    );
  }

  private async pushPresence(
    tenantId: string,
    controllerIds: ReadonlyArray<string>,
  ): Promise<void> {
    for (const controllerId of new Set(controllerIds)) {
      const viewers = [...this.connections.values()].filter(
        (c) => c.tenantId === tenantId && c.controllerId === controllerId,
      );
      if (viewers.length === 0) {
        continue;
      }
      const entries = await this.inTenant(tenantId, (tx) =>
        this.realtime.presenceAt(tx, controllerId),
      );
      for (const connection of viewers) {
        this.send(connection, { type: "presence", controllerId, entries });
      }
    }
  }

  // ── Wartung ──────────────────────────────────────────────────────────────

  /** Abgelaufene Sperren und veraltete Präsenz der verbundenen Mandanten aufräumen (FA-706). */
  private async sweep(): Promise<void> {
    const tenants = new Set([...this.connections.values()].map((c) => c.tenantId));
    for (const tenantId of tenants) {
      try {
        const local = [...this.connections.values()].filter((c) => c.tenantId === tenantId);
        const stale = await this.inTenant(tenantId, async (tx) => {
          for (const connection of local) {
            await this.realtime.touchPresence(tx, connection.id);
          }
          const expired = await this.locks.expire(tx);
          for (const id of expired) {
            await recordLiveEvent(tx, {
              tenantId,
              actorId: undefined,
              visibility: await visibilityOfFieldDevice(tx, id),
              entity: "field_device_lock",
              entityId: id,
              operation: "delete",
            });
          }
          return this.realtime.expirePresence(tx);
        });
        await this.notifyPresence(tenantId, stale);
      } catch (error: unknown) {
        this.logger.warn(`Aufräumen fehlgeschlagen: ${String(error)}`);
      }
    }
  }

  private ping(): void {
    for (const connection of this.connections.values()) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
    }
  }

  // ── Hilfen ───────────────────────────────────────────────────────────────

  private async viewerOf(tx: TenantTx, member: Member): Promise<Viewer> {
    const scope = await this.realtime.viewerScope(tx, member.userId);
    return { member, ...scope };
  }

  private async canSeeController(
    tx: TenantTx,
    connection: Connection,
    controllerId: string,
  ): Promise<boolean> {
    const cabinetId = await this.realtime.cabinetOfController(tx, controllerId);
    return cabinetId !== undefined && canSeeEvent(connection.viewer, cabinetVisibility(cabinetId));
  }

  private lockKey(connection: Connection, fieldDeviceId: string) {
    return {
      tenantId: connection.tenantId,
      userId: connection.userId,
      connectionId: connection.id,
      fieldDeviceId,
    };
  }

  private inTenant<T>(tenantId: string, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return inTenantTransaction(this.database.db, tenantId, work);
  }

  private send(connection: Connection, message: ServerMessage): void {
    if (connection.socket.readyState === connection.socket.OPEN) {
      connection.socket.send(JSON.stringify(message));
    }
  }
}

type UpgradeEmitter = {
  on(
    event: "upgrade",
    listener: (request: IncomingMessage, socket: Duplex, head: Buffer) => void,
  ): void;
};

function isUpgradeEmitter(value: unknown): value is UpgradeEmitter {
  return (
    typeof value === "object" && value !== null && "on" in value && typeof value.on === "function"
  );
}

function rawText(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  return Buffer.isBuffer(data) ? data.toString("utf8") : Buffer.from(data).toString("utf8");
}

const notificationSchema = z.object({
  tenantId: z.uuid(),
  controllerIds: z.array(z.uuid()).optional(),
});

type Notification = z.infer<typeof notificationSchema>;

function parsePayload(payload: string | undefined): Notification | undefined {
  if (payload === undefined) {
    return undefined;
  }
  try {
    const parsed = notificationSchema.safeParse(JSON.parse(payload));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function sqlNotify(channel: string, payload: string) {
  return sql`select pg_notify(${channel}, ${payload})`;
}
