import { Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import type { ComparisonMode, GmsSummary } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import { edeDeliveries, edeApprovals, edeComparisons as runs } from "../db/schema/index.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";

export type ComparisonScope = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly deliveryVersion: number;
};
type NewGmsComparison = {
  readonly version: number;
  readonly mode: ComparisonMode;
  readonly reference: string;
  readonly checksum: string;
  readonly extractChecksum: string;
  readonly summary: GmsSummary;
  readonly author: string;
};
function filter(scope: ComparisonScope) {
  return and(
    eq(runs.tenantId, scope.tenantId),
    eq(runs.controllerId, scope.controllerId),
    eq(runs.deliveryVersion, scope.deliveryVersion),
  );
}
function receipt({
  version,
  mode,
  reference,
  checksum,
  extractChecksum,
  summary,
  author,
  createdAt,
}: typeof runs.$inferSelect) {
  return {
    version,
    mode,
    reference,
    checksum,
    extractChecksum,
    summary,
    author,
    createdAt: createdAt.toISOString(),
  };
}
export type GmsReceipt = ReturnType<typeof receipt>;

@Injectable()
export class GmsRepository {
  async source(tx: TenantTx, scope: ComparisonScope) {
    const [row] = await tx
      .select({
        version: edeDeliveries.version,
        approval: edeApprovals.version,
        manifest: edeDeliveries.manifest,
        assignments: edeDeliveries.assignments,
        checksum: edeDeliveries.checksum,
      })
      .from(edeDeliveries)
      .leftJoin(
        edeApprovals,
        and(
          eq(edeApprovals.tenantId, edeDeliveries.tenantId),
          eq(edeApprovals.controllerId, edeDeliveries.controllerId),
          eq(edeApprovals.version, edeDeliveries.version),
        ),
      )
      .where(
        and(
          eq(edeDeliveries.tenantId, scope.tenantId),
          eq(edeDeliveries.controllerId, scope.controllerId),
          eq(edeDeliveries.version, scope.deliveryVersion),
        ),
      );
    return row;
  }

  async latest(tx: TenantTx, scope: ComparisonScope) {
    const [row] = await tx
      .select({ version: runs.version })
      .from(runs)
      .where(filter(scope))
      .orderBy(desc(runs.version))
      .limit(1);
    return row?.version ?? 0;
  }
  async history(tx: TenantTx, scope: ComparisonScope) {
    const rows = await tx.select().from(runs).where(filter(scope)).orderBy(desc(runs.version));
    return rows.map(receipt);
  }
  async record(tx: TenantTx, ctx: TenantContext, scope: ComparisonScope, data: NewGmsComparison) {
    const [saved] = await tx
      .insert(runs)
      .values({ ...scope, ...data, createdBy: ctx.userId })
      .onConflictDoNothing()
      .returning();
    if (!saved) {
      return undefined;
    }
    await recordChange(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      visibility: { kind: "owner" },
      entity: "ede_comparison",
      operation: "create",
      entityId: saved.id,
      version: data.version,
      oldValues: undefined,
      newValues: {
        controllerId: scope.controllerId,
        deliveryVersion: scope.deliveryVersion,
        version: saved.version,
      },
    });
    return receipt(saved);
  }
}
