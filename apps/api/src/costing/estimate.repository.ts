import { and, desc, eq, sql } from "drizzle-orm";
import { costEstimates } from "../db/schema/index.ts";
import type { TenantTx } from "../db/database.ts";
import type { CostResult } from "@infralink/domain";
import { commercialEvent, expectedPreviousVersion } from "./commercial.repository.ts";
import type { CostScope } from "./commercial.repository.ts";
import type { SaveCost } from "./costing.schemas.ts";
function own(k: CostScope) {
  return and(
    eq(costEstimates.tenantId, k.tenantId),
    eq(costEstimates.companyId, k.companyId),
    eq(costEstimates.projectId, k.projectId),
  );
}
function estimate(row: typeof costEstimates.$inferSelect) {
  const {
    id,
    input,
    counts,
    name,
    projectName,
    version,
    companyId: firmId,
    result,
    materialReportId: materialId,
    priceBookId: bookId,
  } = row;
  return {
    id,
    by: row.createdByName,
    at: row.createdAt.toISOString(),
    version,
    firmId,
    name,
    projectName,
    materialId,
    bookId,
    counts,
    input,
    result,
  };
}
export class EstimateRepository {
  async history(tx: TenantTx, key: CostScope) {
    const rows = await tx
      .select({
        id: costEstimates.id,
        version: costEstimates.version,
        name: costEstimates.name,
        at: costEstimates.createdAt,
        total: sql<string | null>`${costEstimates.result}->>'total'`,
        mode: sql<SaveCost["input"]["mode"]>`${costEstimates.input}->>'mode'`,
      })
      .from(costEstimates)
      .where(own(key))
      .orderBy(desc(costEstimates.version));
    return rows.map((r) => ({
      ...r,
      at: r.at.toISOString(),
      total: r.total === null ? null : Number(r.total),
    }));
  }
  async read(tx: TenantTx, key: CostScope, id: string) {
    const [row] = await tx
      .select()
      .from(costEstimates)
      .where(and(own(key), eq(costEstimates.id, id)));
    return row ? estimate(row) : null;
  }
  async append(
    tx: TenantTx,
    key: CostScope,
    createdBy: string,
    by: string,
    projectName: string,
    body: SaveCost,
    result: CostResult,
  ) {
    const { tenantId, companyId, projectId } = key;
    const [last] = await tx
      .select({ version: costEstimates.version })
      .from(costEstimates)
      .where(own(key))
      .orderBy(desc(costEstimates.version))
      .limit(1);
    if (!expectedPreviousVersion(last, body.version)) {
      return null;
    }
    const { input, name, counts, materialId: materialReportId, bookId: priceBookId } = body;
    const [row] = await tx
      .insert(costEstimates)
      .values({
        tenantId,
        companyId,
        projectId,
        createdBy,
        createdByName: by,
        projectName,
        name,
        input,
        counts,
        result,
        priceBookId,
        materialReportId,
        version: body.version + 1,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      return null;
    }
    await commercialEvent(tx, key, "cost_estimate");
    return estimate(row);
  }
}
