import type { Visibility } from "@infralink/domain";
import { and, asc, gt, not, sql } from "drizzle-orm";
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
  await tx.insert(auditLog).values({
    tenantId: change.tenantId,
    actorId: change.actorId,
    entity: change.entity,
    entityId: target.entityId,
    operation: change.operation,
    oldValues: change.oldValues,
    newValues:
      change.newValues ?? (target.scope === undefined ? undefined : { scope: target.scope }),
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
    visibility: event.visibility.kind,
    visibilityId: "id" in event.visibility ? event.visibility.id : undefined,
    entity: event.entity,
    entityId: event.entityId,
    operation: event.operation,
    changedFields: [],
  });
}

type DomainEventRow = typeof domainEvents.$inferSelect;

export type EventBatch = {
  readonly events: ReadonlyArray<DomainEventRow>;
  /** Es gibt neuere Ereignisse, die noch nicht lückenlos lieferbar sind: später erneut fragen. */
  readonly pending: boolean;
  /** `afterSeq` liegt vor der Aufräumung der Outbox (7 Tage): der Client muss neu laden statt nachholen. */
  readonly resetRequired: boolean;
};

const deliverable = sql`${domainEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`;

/**
 * Ereignisse nach `afterSeq` zum Nachholen nach einem Verbindungsabbruch (FA-707). `seq` wird beim Einfügen
 * vergeben, sichtbar wird ein Ereignis erst beim Commit; eine noch offene Transaktion kann also später eine
 * kleinere Nummer sichtbar machen. Geliefert werden deshalb nur Ereignisse aus Transaktionen, die älter sind
 * als die älteste noch laufende. Weil diese Grenze für den ganzen Cluster gilt, meldet `pending`, dass der
 * Aufrufer nachfragen muss, auch wenn kein weiteres NOTIFY kommt.
 */
export async function eventsSince(
  tx: TenantTx,
  afterSeq: number,
  limit = 500,
): Promise<EventBatch> {
  const [state] = await tx
    .execute<{ pruned_through: string }>(sql`select pruned_through from outbox_state`)
    .then((result) => result.rows);
  if (afterSeq < Number(state?.pruned_through ?? 0)) {
    return { events: [], pending: false, resetRequired: true };
  }
  const events = await tx
    .select()
    .from(domainEvents)
    .where(and(gt(domainEvents.seq, afterSeq), deliverable))
    .orderBy(asc(domainEvents.seq))
    .limit(limit);
  const lastSeq = events.at(-1)?.seq ?? afterSeq;
  const [waiting] = await tx
    .select({ seq: domainEvents.seq })
    .from(domainEvents)
    .where(and(gt(domainEvents.seq, lastSeq), not(deliverable)))
    .limit(1);
  return { events, pending: waiting !== undefined, resetRequired: false };
}

/**
 * Nur ein Audit-Eintrag, ohne Live-Ereignis: Einzelheiten einer Massenänderung, deren Ereignis `recordChange`
 * schon geschrieben hat (z. B. alte und neue Object Names in Blöcken, FA-204, FA-704).
 */
export async function recordAuditDetail(
  tx: TenantTx,
  detail: {
    readonly tenantId: string;
    readonly actorId: string | undefined;
    readonly entity: string;
    readonly oldValues: AuditValues;
    readonly newValues: AuditValues;
  },
): Promise<void> {
  await tx.insert(auditLog).values({ ...detail, entityId: undefined, operation: "bulk-update" });
}
