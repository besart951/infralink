import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { tenants } from "../db/schema/index.ts";

export type TenantRow = typeof tenants.$inferSelect;

/** Der eigene Mandant; RLS lässt nur ihn lesen und ändern (FA-101). */
export class TenantRepository {
  async current(tx: TenantTx, tenantId: string): Promise<TenantRow | undefined> {
    const [row] = await tx.select().from(tenants).where(eq(tenants.id, tenantId));
    return row;
  }

  async rename(
    tx: TenantTx,
    actorId: string,
    tenant: TenantRow,
    expectedVersion: number,
    name: string,
  ): Promise<Result<TenantRow, { readonly code: "VERSION_CONFLICT" }>> {
    if (tenant.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    if (tenant.name === name) {
      return ok(tenant);
    }
    const [row] = await tx
      .update(tenants)
      .set({ name, version: sql`${tenants.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(tenants.id, tenant.id), eq(tenants.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: { kind: "admins" },
      tenantId: tenant.id,
      actorId,
      entity: "tenant",
      entityId: tenant.id,
      operation: "update",
      version: row.version,
      oldValues: { name: tenant.name },
      newValues: { name: row.name },
    });
    return ok(row);
  }
}
