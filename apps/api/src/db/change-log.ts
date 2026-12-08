import type { TenantTx } from "./database.ts";
import type { AuditValues } from "./schema/audit-values.ts";
import { auditLog, domainEvents } from "./schema/index.ts";

const CHANGE_OPERATIONS = ["create", "update", "delete", "bulk-update"] as const;
type ChangeOperation = (typeof CHANGE_OPERATIONS)[number];

export type Change = {
  readonly tenantId: string;
  readonly actorId: string | undefined;
  readonly projectId?: string;
  readonly entity: string;
  readonly entityId: string;
  readonly operation: ChangeOperation;
  readonly version: number | undefined;
  readonly oldValues: AuditValues | undefined;
  readonly newValues: AuditValues | undefined;
};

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
 * (AGENTS.md Invarianten, FA-704, FA-707).
 */
export async function recordChange(tx: TenantTx, change: Change): Promise<void> {
  await tx.insert(domainEvents).values({
    tenantId: change.tenantId,
    projectId: change.projectId,
    entity: change.entity,
    entityId: change.entityId,
    operation: change.operation,
    version: change.version,
    changedFields: [...changedFields(change)],
  });
  await tx.insert(auditLog).values({
    tenantId: change.tenantId,
    actorId: change.actorId,
    entity: change.entity,
    entityId: change.entityId,
    operation: change.operation,
    oldValues: change.oldValues,
    newValues: change.newValues,
  });
}
