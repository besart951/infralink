import type { ClientMessage, ServerMessage } from "@infralink/domain";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import WebSocket from "ws";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import {
  createdDeviceSchema,
  deviceDetailSchema,
  deviceListSchema,
} from "../../src/devices/field-device.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness } from "../support/harness.ts";
import { startHarness, WEB_ORIGIN } from "../support/harness.ts";
import { master } from "../support/reference-master.ts";

/**
 * Echtzeit (M8): Anmeldung der Live-Verbindung (#66), Verteilung nur an Berechtigte (T-14), Nachholen nach
 * Unterbruch (FA-707), Sperre pro Feldgerät (T-13) und Präsenz (Pflichtenheft 7.4).
 */

/** Nachrichten des Tests; «lock» ohne Gerät prüft die Ablehnung ungültiger Nachrichten. */
type Outgoing = ClientMessage | { readonly type: "lock" };

type Client = {
  readonly socket: WebSocket;
  readonly messages: Array<ServerMessage>;
  send(message: Outgoing): void;
  waitFor<T extends ServerMessage>(
    match: (message: ServerMessage) => message is T,
    ms?: number,
  ): Promise<T>;
  close(): Promise<void>;
};

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
const ids = { group: "", cabinet: "", plant: "", controller: "", device: "", project: "" };

function isMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value;
}

function connect(
  email: string | undefined,
  origin = WEB_ORIGIN,
  tenant = h.tenant,
): Promise<Client> {
  const headers = email === undefined ? { origin } : { origin, cookie: h.cookieOf(email) };
  const socket = new WebSocket(`ws://${h.baseUrl}/realtime?tenant=${tenant}`, { headers });
  const messages: Array<ServerMessage> = [];
  const waiters: Array<() => void> = [];
  socket.on("message", (data) => {
    const value: unknown = JSON.parse(String(data));
    if (isMessage(value)) {
      messages.push(value);
      for (const wake of waiters.splice(0)) {
        wake();
      }
    }
  });
  const client: Client = {
    socket,
    messages,
    send: (message) => socket.send(JSON.stringify(message)),
    waitFor: async (match, ms = 1000) => {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = messages.find(match);
        if (found !== undefined) {
          return found;
        }
        const left = deadline - Date.now();
        if (left <= 0) {
          throw new Error(`Nachricht nicht innert ${ms} ms: ${JSON.stringify(messages)}`);
        }
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
          setTimeout(resolve, left);
        });
      }
    },
    close: () =>
      new Promise((resolve) => {
        socket.once("close", () => resolve());
        socket.close();
      }),
  };
  return new Promise((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) =>
      reject(new Error(`HTTP ${response.statusCode}`)),
    );
    socket.once("error", reject);
    socket.once("message", () => resolve(client));
  });
}

const isReady = (message: ServerMessage): message is Extract<ServerMessage, { type: "ready" }> =>
  message.type === "ready";

function eventFor(entity: string, entityId?: string) {
  return (message: ServerMessage): message is Extract<ServerMessage, { type: "event" }> =>
    message.type === "event" &&
    message.event.entity === entity &&
    (entityId === undefined || message.event.entityId === entityId);
}

const isLockResult = (
  message: ServerMessage,
): message is Extract<ServerMessage, { type: "lock-result" }> => message.type === "lock-result";

function presenceWith(count: number) {
  return (message: ServerMessage): message is Extract<ServerMessage, { type: "presence" }> =>
    message.type === "presence" && message.entries.length === count;
}

async function detail(agent: TestAgent, id: string) {
  return deviceDetailSchema.parse((await h.call(agent, "get", `/field-devices/${id}`)).body);
}

beforeAll(async () => {
  h = await startHarness();
  const ownerId = await h.member("owner", "mte@fzag.example");
  await h.database.admin.query(
    "update tenant_member set display_name=$1 where tenant_id=$2 and user_id=$3",
    ["Anja MTE", h.tenant, ownerId],
  );
  const plannerId = await h.member("planner", "planer@planer.example");
  await h.member("planner", "fremd@planer.example");
  const readerId = await h.member("planner", "leser@planer.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  await h.signIn("fremd@planer.example");
  await h.signIn("leser@planer.example");
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(false), "Master V2.2.3")).body,
  );
  if (report.version === null) {
    throw new Error("kein Entwurf");
  }
  catalogVersionSchema.parse(
    (
      await h.call(owner, "post", `/catalog-versions/${report.version.id}/publish`, {
        version: report.version.version,
      })
    ).body,
  );
  const admin = h.database.admin;
  const tenant = h.tenant;
  const iws = await insertId(
    admin,
    "insert into iws_code (tenant_id, letter, number) values ($1, 'B', 15)",
    [tenant],
  );
  ids.group = await insertId(
    admin,
    "insert into building_group (tenant_id, number, name) values ($1, 228, 'Busgate Süd')",
    [tenant],
  );
  await admin.query(
    "insert into building_group_iws_code (tenant_id, building_group_id, iws_code_id) values ($1, $2, $3)",
    [tenant, ids.group, iws],
  );
  ids.cabinet = await insertId(
    admin,
    "insert into control_cabinet (tenant_id, building_group_id, first_plant, name, iws_code_id) values ($1, $2, 1111, 'Klimazentrale', $3)",
    [tenant, ids.group, iws],
  );
  ids.plant = await insertId(
    admin,
    "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 2111, 'Raumautomation')",
    [tenant, ids.group, ids.cabinet],
  );
  ids.controller = await insertId(
    admin,
    "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'B', 1501228)",
    [tenant, ids.cabinet],
  );
  await admin.query(
    "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
    [tenant, ids.controller, ids.plant, ids.cabinet],
  );
  await admin.query(
    "insert into room (tenant_id, plant_id, kind, index, room_number, name) values ($1, $2, 'R', 3, '1-146', 'Raum')",
    [tenant, ids.plant],
  );
  ids.project = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate', '2026-01-01', '2026-12-31')",
    [tenant],
  );
  await admin.query(
    "insert into project_control_cabinet (tenant_id, project_id, control_cabinet_id) values ($1, $2, $3)",
    [tenant, ids.project, ids.cabinet],
  );
  await admin.query(
    "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit')",
    [tenant, ids.project, plannerId],
  );
  await admin.query(
    "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'read-only')",
    [tenant, ids.project, readerId],
  );
  const created = await h.call(owner, "post", `/controllers/${ids.controller}/field-devices`, {
    plantId: ids.plant,
    systemPart: "R03",
    apparatus: "Vtl",
    templatePattern: "AaaVtlNN",
    textIndividual: "1-146",
    position: 14,
  });
  ids.device = createdDeviceSchema.parse(created.body).id;
}, 180_000);

afterAll(async () => {
  await h.stop();
});

describe("Live-Verbindung (#66)", () => {
  test("ohne Anmeldung, fremde Herkunft oder fremder Mandant abgewiesen", async () => {
    await expect(connect(undefined)).rejects.toThrow("HTTP 401");
    await expect(connect("mte@fzag.example", "https://evil.example")).rejects.toThrow("HTTP 403");
    await expect(
      connect("mte@fzag.example", WEB_ORIGIN, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow("HTTP 403");
    const client = await connect("mte@fzag.example");
    expect((await client.waitFor(isReady)).cursor).toMatch(/^\d+:\d+$/);
    client.send({ type: "lock" });
    expect(await client.waitFor((m): m is ServerMessage => m.type === "error")).toMatchObject({
      code: "INVALID",
    });
    await client.close();
  });
});

describe("Live-Updates nur an Berechtigte (T-14, FA-707)", () => {
  test("B sieht Gruppenname und Description innert 1 s, C ohne Projektzugriff nichts", async () => {
    const a = await connect("mte@fzag.example");
    const b = await connect("planer@planer.example");
    const c = await connect("fremd@planer.example");
    await Promise.all([a, b, c].map((client) => client.waitFor(isReady)));
    const started = Date.now();
    const renamed = await h.call(owner, "patch", `/building-groups/${ids.group}`, {
      name: "Busgate Nord",
      sector: null,
      version: 1,
    });
    expect(renamed.status).toBe(200);
    const current = await detail(owner, ids.device);
    const objectValues = { AO01: { textFix: "Stellsignal Heizen" } };
    const saved = await h.call(owner, "put", `/field-devices/${ids.device}`, {
      version: current.device.version,
      position: current.device.position,
      textIndividual: current.device.textIndividual,
      roomNumber: current.device.roomNumber,
      bmk: null,
      responsibility: current.device.responsibility,
      enabledOptionals: [],
      placeholderValues: {},
      specification: {},
      objectValues,
      customObjects: [],
    });
    expect(saved.status).toBe(200);
    await b.waitFor(eventFor("building_group", ids.group));
    const device = await b.waitFor(eventFor("field_device", ids.device));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(device.event.visibility).toEqual({ kind: "cabinet", id: ids.cabinet });
    await a.waitFor(eventFor("field_device", ids.device));
    expect(c.messages.filter((message) => message.type === "event")).toEqual([]);
    await Promise.all([a, b, c].map((client) => client.close()));
  });

  test("nach Unterbruch holt der Client verpasste Änderungen nach", async () => {
    const first = await connect("planer@planer.example");
    const seen = (await first.waitFor(isReady)).cursor;
    await first.close();
    const west = await h.call(owner, "patch", `/building-groups/${ids.group}`, {
      name: "Busgate West",
      sector: null,
      version: 2,
    });
    expect(west.status).toBe(200);
    const again = await connect("planer@planer.example");
    await again.waitFor(isReady);
    again.send({ type: "resume", after: seen });
    const missed = await again.waitFor(eventFor("building_group", ids.group));
    expect(missed.event.changedFields).toContain("name");
    // Nur ein Nachholen pro Verbindung (Schutz vor Last).
    again.send({ type: "resume", after: "0:0" });
    expect(await again.waitFor((m): m is ServerMessage => m.type === "error")).toMatchObject({
      code: "INVALID",
    });
    await again.close();
    const fresh = await connect("planer@planer.example");
    await fresh.waitFor(isReady);
    // Alles seit Beginn: liegt vor dem Aufräumen der Outbox, also nachholbar statt Neuladen.
    fresh.send({ type: "resume", after: "0:0" });
    await fresh.waitFor(eventFor("catalog_version"));
    await fresh.close();
  });
});

describe("Sperre pro Feldgerät (T-13, FA-706)", () => {
  test("A sperrt per Fokus; B sieht die Sperre, kann nicht sperren und nicht speichern", async () => {
    const a = await connect("mte@fzag.example");
    const b = await connect("planer@planer.example");
    await Promise.all([a.waitFor(isReady), b.waitFor(isReady)]);
    a.send({ type: "lock", fieldDeviceId: ids.device });
    expect(await a.waitFor(isLockResult)).toMatchObject({ ok: true });
    const started = Date.now();
    await b.waitFor(eventFor("field_device_lock", ids.device));
    expect(Date.now() - started).toBeLessThan(1000);
    b.send({ type: "lock", fieldDeviceId: ids.device });
    expect(await b.waitFor(isLockResult)).toMatchObject({
      ok: false,
      holder: { name: "Anja MTE" },
    });
    const list = deviceListSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controller}/field-devices`)).body,
    );
    expect(list.devices[0]?.lockedBy).toMatchObject({ name: "Anja MTE" });
    const current = await detail(planner, ids.device);
    const body = {
      version: current.device.version,
      position: current.device.position,
      textIndividual: current.device.textIndividual,
      roomNumber: current.device.roomNumber,
      bmk: null,
      responsibility: current.device.responsibility,
      enabledOptionals: [],
      placeholderValues: {},
      specification: {},
      objectValues: {},
      customObjects: [],
    };
    const refused = await h.call(planner, "put", `/field-devices/${ids.device}`, body);
    expect(refused.status).toBe(423);
    const bulk = await h.call(planner, "post", `/controllers/${ids.controller}/objects/bulk`, {
      ids: current.objects.map((row) => row.id),
      // FA-514: Auch bei Versionskonflikt hat die fremde Sperre Vorrang.
      versions: current.objects.map((row) => row.version + 1),
      field: "gmsVisible",
      value: false,
    });
    expect(bulk.status).toBe(423);
    expect(refused.body).toMatchObject({ code: "LOCKED" });
    // Nach 2 Minuten ohne Heartbeat ist das Gerät frei: Ablauf vorziehen statt warten.
    await h.database.admin.query(
      "update field_device_lock set expires_at = now() - interval '1 second' where field_device_id = $1",
      [ids.device],
    );
    expect((await h.call(planner, "put", `/field-devices/${ids.device}`, body)).status).toBe(200);
    b.messages.length = 0;
    b.send({ type: "lock", fieldDeviceId: ids.device });
    expect(await b.waitFor(isLockResult)).toMatchObject({ ok: true });
    // Verbindungsende (Tab zu) gibt die Sperre frei.
    await b.close();
    const released = await a.waitFor(
      (message): message is Extract<ServerMessage, { type: "event" }> =>
        message.type === "event" &&
        message.event.entity === "field_device_lock" &&
        message.event.operation === "delete",
    );
    expect(released.event.entityId).toBe(ids.device);
    await a.close();
  });
});

describe("Sperre nur für Bearbeitende (Review M8)", () => {
  test("wer nur liest, sperrt nicht und blockiert niemanden", async () => {
    const reader = await connect("leser@planer.example");
    await reader.waitFor(isReady);
    reader.send({ type: "lock", fieldDeviceId: ids.device });
    expect(await reader.waitFor(isLockResult)).toMatchObject({ ok: false, holder: null });
    await reader.close();
  });
});

describe("Präsenz (Pflichtenheft 7.4)", () => {
  test("FA-101, FA-706 #238: Präsenz am Controller verwendet denselben Mandantennamen wie die Sperre", async () => {
    const a = await connect("mte@fzag.example");
    const b = await connect("planer@planer.example");
    const c = await connect("fremd@planer.example");
    await Promise.all([a, b, c].map((client) => client.waitFor(isReady)));
    a.send({ type: "view", controllerId: ids.controller, fieldDeviceId: ids.device });
    b.send({ type: "view", controllerId: ids.controller, fieldDeviceId: null });
    const presence = await b.waitFor(presenceWith(2));
    expect(presence.entries.map((entry) => entry.name).toSorted()).toEqual([
      "Anja MTE",
      "planer@planer.example",
    ]);
    c.send({ type: "view", controllerId: ids.controller, fieldDeviceId: null });
    expect(await c.waitFor((m): m is ServerMessage => m.type === "error")).toMatchObject({
      code: "FORBIDDEN",
    });
    await a.close();
    const left = await b.waitFor(presenceWith(1));
    expect(left.entries[0]?.name).toBe("planer@planer.example");
    await Promise.all([b, c].map((client) => client.close()));
  });
});
