import type { Result, Visibility } from "@infralink/domain";
import { err } from "@infralink/domain";
import { and, asc, desc, eq, not, sql } from "drizzle-orm";
import type { TenantTx } from "./database.ts";
import type { AuditValues } from "./schema/audit-values.ts";
import { auditLog, domainEvents } from "./schema/index.ts";

const CHANGE_OPERATIONS = ["create", "update", "delete", "bulk-update"] as const;
type ChangeOperation = (typeof CHANGE_OPERATIONS)[number];

type ChangeBase = {
  readonly tenantId: string;
  readonly actorId: string | undefined;
  readonly projectId?: string;
  /** Wer das Live-Ereignis erhält (ADR 0004, T-14). */
  readonly visibility: Visibility;
  readonly entity: string;
  readonly oldValues: AuditValues | undefined;
  readonly newValues: AuditValues | undefined;
};

/** Änderung an einem Objekt oder Massenänderung mit Geltungsbereich (AGENTS.md: ein Ereignis pro Massenänderung). */
export type Change = ChangeBase &
  (
    | {
        readonly operation: Exclude<ChangeOperation, "bulk-update">;
        readonly entityId: string;
        readonly version: number;
      }
    | { readonly operation: "bulk-update"; readonly scope: Readonly<Record<string, string>> }
  );

function changedFields(change: Change): ReadonlyArray<string> {
  const keys = new Set([
    ...Object.keys(change.oldValues ?? {}),
    ...Object.keys(change.newValues ?? {}),
  ]);
  return [...keys].filter(
    (key) => JSON.stringify(change.oldValues?.[key]) !== JSON.stringify(change.newValues?.[key]),
  );
}

/** Transaktionen einer Massenänderung: Einzelereignisse unterdrückt, ausser für diese Arten. */
const collapsed = new WeakMap<TenantTx, ReadonlySet<string>>();

/**
 * Massenänderung über viele Datensätze (z. B. B5-Import): Audit-Einträge bleiben pro Datensatz, Live-Ereignisse
 * einzelner Datensätze entfallen; der Aufrufer schreibt am Ende ein `bulk-update` mit Geltungsbereich (AGENTS.md:
 * ein Ereignis pro Massenänderung). `keep` nennt Arten, deren Ereignis trotzdem nötig ist, etwa `project`, weil es
 * die Sichtbarkeit verbundener Konten neu bestimmt.
 */
export async function withCollapsedEvents<T>(
  tx: TenantTx,
  keep: ReadonlyArray<string>,
  work: () => Promise<T>,
): Promise<T> {
  collapsed.set(tx, new Set(keep));
  try {
    return await work();
  } finally {
    collapsed.delete(tx);
  }
}

const SAVEPOINT_ROLLBACK = new Error("Savepoint wegen eines erwartbaren Fehlers zurückgerollt");

/**
 * Schritt in einem Savepoint: liefert er einen Fehler, rollt nur dieser Schritt zurück, die Transaktion läuft
 * weiter (z. B. ein Feldgerät im Abgleich, das seit der Vorschau geändert wurde). Eine Massenänderung gilt auch
 * im Savepoint.
 */
export async function inSavepoint<T, E>(
  tx: TenantTx,
  work: (savepoint: TenantTx) => Promise<Result<T, E>>,
): Promise<Result<T, E>> {
  let failure: { readonly error: E } | undefined;
  try {
    return await tx.transaction(async (savepoint) => {
      const keep = collapsed.get(tx);
      if (keep !== undefined) {
        collapsed.set(savepoint, keep);
      }
      const result = await work(savepoint);
      if (!result.ok) {
        failure = { error: result.error };
        throw SAVEPOINT_ROLLBACK;
      }
      return result;
    });
  } catch (error: unknown) {
    if (failure !== undefined && error === SAVEPOINT_ROLLBACK) {
      return err(failure.error);
    }
    throw error;
  }
}

function suppressed(tx: TenantTx, change: Change): boolean {
  const keep = collapsed.get(tx);
  return keep !== undefined && change.operation !== "bulk-update" && !keep.has(change.entity);
}

/**
 * Schreibt Live-Ereignis (Outbox) und Audit-Eintrag in dieselbe Transaktion wie die Änderung
 * (AGENTS.md Invarianten, FA-704, FA-707). Ein Update ohne geänderte Felder schreibt nichts.
 */
export async function recordChange(tx: TenantTx, change: Change): Promise<void> {
  const fields = changedFields(change);
  if (change.operation === "update" && fields.length === 0) {
    return;
  }
  const target =
    change.operation === "bulk-update"
      ? { entityId: undefined, version: undefined, scope: change.scope }
      : { entityId: change.entityId, version: change.version, scope: undefined };
  if (!suppressed(tx, change)) {
    await tx.insert(domainEvents).values({
      tenantId: change.tenantId,
      projectId: change.projectId,
      visibility: change.visibility.kind,
      visibilityId: "id" in change.visibility ? change.visibility.id : undefined,
      actorId: change.actorId,
      entity: change.entity,
      operation: change.operation,
      changedFields: [...fields],
      ...target,
    });
  }
  await tx.insert(auditLog).values({
    tenantId: change.tenantId,
    actorId: change.actorId,
    entity: change.entity,
    entityId: target.entityId,
    operation: change.operation,
    oldValues: change.oldValues,
    // Der Geltungsbereich steht immer im Audit-Eintrag, damit die Historie eines Controllers ihn findet (FA-704).
    newValues:
      target.scope === undefined ? change.newValues : { ...change.newValues, scope: target.scope },
  });
}

/**
 * Nur ein Live-Ereignis ohne Audit-Eintrag, für flüchtige Zustände wie die Sperre eines Feldgeräts (FA-706):
 * andere sollen sie sofort sehen, ins Änderungsprotokoll gehören sie nicht.
 */
export async function recordLiveEvent(
  tx: TenantTx,
  event: {
    readonly tenantId: string;
    readonly actorId: string | undefined;
    readonly visibility: Visibility;
    readonly entity: string;
    readonly entityId: string;
    readonly operation: "create" | "update" | "delete";
  },
): Promise<void> {
  await tx.insert(domainEvents).values({
    tenantId: event.tenantId,
    actorId: event.actorId,
    projectId: "projectId" in event.visibility ? event.visibility.projectId : undefined,
    visibility: event.visibility.kind,
    visibilityId: "id" in event.visibility ? event.visibility.id : undefined,
    entity: event.entity,
    entityId: event.entityId,
    operation: event.operation,
    changedFields: [],
  });
}

type DomainEventRow = typeof domainEvents.$inferSelect;

/**
 * Stand in der Outbox: Transaktions-ID und Nummer. Geliefert wird in dieser Reihenfolge, nicht nach `seq` allein:
 * eine noch laufende Transaktion mit höherer ID kann eine kleinere Nummer haben (Review M8). Jede Transaktion, die
 * später sichtbar wird, hat eine ID ab `pg_snapshot_xmin` und liegt damit hinter allem bereits Gelieferten.
 */
export type EventCursor = { readonly txId: string; readonly seq: number };

export const START_CURSOR: EventCursor = { txId: "0", seq: 0 };

export function formatCursor(cursor: EventCursor): string {
  return `${cursor.txId}:${cursor.seq}`;
}

export function parseCursor(text: string): EventCursor | undefined {
  const match = /^(\d{1,20}):(\d{1,18})$/.exec(text);
  return match?.[1] === undefined || match[2] === undefined
    ? undefined
    : { txId: match[1], seq: Number(match[2]) };
}

/** `a` liegt nach `b`. */
export function cursorAfter(a: EventCursor, b: EventCursor): boolean {
  const ta = BigInt(a.txId);
  const tb = BigInt(b.txId);
  return ta === tb ? a.seq > b.seq : ta > tb;
}

export function cursorOf(row: { readonly txId: string; readonly seq: number }): EventCursor {
  return { txId: row.txId, seq: row.seq };
}

export type EventBatch = {
  readonly events: ReadonlyArray<DomainEventRow>;
  /** Es gibt neuere Ereignisse, die noch nicht lückenlos lieferbar sind: später erneut fragen. */
  readonly pending: boolean;
  /** Der Stand liegt vor der Aufräumung der Outbox (7 Tage): der Client muss neu laden statt nachholen. */
  readonly resetRequired: boolean;
};

const deliverable = sql`${domainEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`;

/**
 * Ereignisse nach `after` zum Verteilen und Nachholen (FA-707). Geliefert werden nur Ereignisse aus
 * Transaktionen, die älter sind als die älteste noch laufende, in der Reihenfolge (Transaktion, Nummer). Weil
 * diese Grenze für den ganzen Cluster gilt, meldet `pending`, dass der Aufrufer nachfragen muss, auch wenn kein
 * weiteres NOTIFY kommt.
 */
export async function eventsSince(
  tx: TenantTx,
  after: EventCursor,
  limit = 500,
): Promise<EventBatch> {
  const [state] = await tx
    .execute<{ pruned_through: string }>(sql`select pruned_through from outbox_state`)
    .then((result) => result.rows);
  if (after.seq < Number(state?.pruned_through ?? 0)) {
    return { events: [], pending: false, resetRequired: true };
  }
  const events = await tx
    .select()
    .from(domainEvents)
    .where(
      and(
        sql`(${domainEvents.txId}, ${domainEvents.seq}) > (${after.txId}::xid8, ${after.seq}::bigint)`,
        deliverable,
      ),
    )
    .orderBy(asc(domainEvents.txId), asc(domainEvents.seq))
    .limit(limit);
  const [waiting] = await tx
    .select({ seq: domainEvents.seq })
    .from(domainEvents)
    .where(not(deliverable))
    .limit(1);
  return { events, pending: waiting !== undefined, resetRequired: false };
}

/** Neuester lieferbarer Stand, ab dem ein neuer Client ohne Lücke mitliest. */
export async function latestCursor(tx: TenantTx): Promise<EventCursor> {
  const [row] = await tx
    .select({ txId: domainEvents.txId, seq: domainEvents.seq })
    .from(domainEvents)
    .where(deliverable)
    .orderBy(desc(domainEvents.txId), desc(domainEvents.seq))
    .limit(1);
  return row === undefined ? START_CURSOR : cursorOf(row);
}

/** Stand eines bekannten Ereignisses; für Tests und Aufrufer, die nur die Nummer kennen. */
export async function cursorAtSeq(tx: TenantTx, seq: number): Promise<EventCursor> {
  const [row] = await tx
    .select({ txId: domainEvents.txId, seq: domainEvents.seq })
    .from(domainEvents)
    .where(eq(domainEvents.seq, seq));
  return row === undefined ? { txId: "0", seq } : cursorOf(row);
}

/** Ein Eintrag der Historie eines BACnet-Objekts (FA-704). */
export type ObjectAudit = {
  readonly objectId: string;
  readonly operation: "create" | "update" | "delete";
  readonly oldValues: AuditValues | undefined;
  readonly newValues: AuditValues | undefined;
};

/**
 * Audit-Einträge pro Objekt, ohne eigenes Live-Ereignis: Das Ereignis schreibt die umfassende Änderung (Gerät,
 * Massenänderung, Umbenennung). So ist für jedes Objekt die vollständige Historie abrufbar (FA-704).
 */
export async function recordObjectAudit(
  tx: TenantTx,
  actor: { readonly tenantId: string; readonly actorId: string | undefined },
  entries: ReadonlyArray<ObjectAudit>,
): Promise<void> {
  return recordAuditBatch(
    tx,
    actor,
    "bacnet_object",
    entries.map(({ objectId, ...values }) => ({ entityId: objectId, ...values })),
  );
}

/** FA-704. Eine Historienzeile pro Datensatz, blockweise zur zugehörigen Massenänderung. */
export async function recordAuditBatch(
  tx: TenantTx,
  actor: { readonly tenantId: string; readonly actorId: string | undefined },
  entity: "bacnet_object" | "field_device",
  entries: ReadonlyArray<Omit<ObjectAudit, "objectId"> & { readonly entityId: string }>,
): Promise<void> {
  for (let start = 0; start < entries.length; start += 500) {
    await tx.insert(auditLog).values(
      entries.slice(start, start + 500).map((entry) => ({
        tenantId: actor.tenantId,
        actorId: actor.actorId,
        entity,
        entityId: entry.entityId,
        operation: entry.operation,
        oldValues: entry.oldValues,
        newValues: entry.newValues,
      })),
    );
  }
}
