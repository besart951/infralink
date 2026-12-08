import { and, asc, gt, sql } from "drizzle-orm";
import type { TenantTx } from "./database.ts";
import type { AuditValues } from "./schema/audit-values.ts";
import { auditLog, domainEvents } from "./schema/index.ts";

const CHANGE_OPERATIONS = ["create", "update", "delete", "bulk-update"] as const;
type ChangeOperation = (typeof CHANGE_OPERATIONS)[number];

type ChangeBase = {
  readonly tenantId: string;
  readonly actorId: string | undefined;
  readonly projectId?: string;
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

export type DomainEventRow = typeof domainEvents.$inferSelect;

/**
 * Ereignisse nach `afterSeq` zum Nachholen nach einem Verbindungsabbruch (FA-707). `seq` wird beim Einfügen
 * vergeben, sichtbar wird ein Ereignis erst beim Commit; eine noch offene Transaktion kann also später eine
 * kleinere Nummer sichtbar machen. Geliefert werden deshalb nur Ereignisse aus Transaktionen, die älter sind
 * als die älteste noch laufende: danach kommt keine kleinere Nummer mehr dazu.
 */
export async function eventsSince(
  tx: TenantTx,
  afterSeq: number,
  limit = 500,
): Promise<ReadonlyArray<DomainEventRow>> {
  return tx
    .select()
    .from(domainEvents)
    .where(
      and(
        gt(domainEvents.seq, afterSeq),
        sql`${domainEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`,
      ),
    )
    .orderBy(asc(domainEvents.seq))
    .limit(limit);
}
