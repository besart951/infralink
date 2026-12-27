import { and, count, desc, asc, eq, inArray, sql } from "drizzle-orm";
import {
  tenantMembers,
  companies,
  projectMembers,
  fieldDevices,
  bacnetObjects,
  functionReports,
} from "../db/schema/index.ts";
import { recordLiveEvent } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
export type CostScope = {
  tenantId: string;
  projectId: string;
  companyId: string;
  customer: boolean;
};

export class CommercialRepository {
  /** Der bestätigte Mandant kommt aus TenantGuard, die Zuordnung erneut aus genau dieser Transaktion. */
  async scope(tx: TenantTx, ctx: TenantContext, projectId: string, write: boolean) {
    const { tenantId, userId, member } = ctx;
    const query = tx
      .select({ name: companies.name, by: tenantMembers.displayName })
      .from(tenantMembers)
      .innerJoin(
        companies,
        and(
          eq(companies.id, tenantMembers.companyId),
          eq(companies.tenantId, tenantMembers.tenantId),
        ),
      )
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.userId, userId),
          eq(tenantMembers.companyId, member.companyId),
          eq(companies.type, member.companyType),
          eq(tenantMembers.isAdmin, member.isAdmin),
        ),
      );
    const [identity] = await (write ? query.for("share") : query);
    if (!identity) {
      return null;
    }
    const customer = member.companyType === "owner",
      companyId = member.companyId;
    if (write && !customer) {
      const [assignment] = await tx
        .select({ access: projectMembers.access })
        .from(projectMembers)
        .where(
          and(
            eq(projectMembers.tenantId, tenantId),
            eq(projectMembers.userId, userId),
            eq(projectMembers.projectId, projectId),
          ),
        )
        .for("share");
      if (assignment?.access !== "edit") {
        return null;
      }
    }
    await tx.execute(
      sql`select set_config('app.cost_company',${customer ? "" : companyId},true),set_config('app.cost_customer',${customer ? "yes" : "no"},true)`,
    );
    return { key: { tenantId, projectId, companyId, customer }, ...identity };
  }
  async counts(tx: TenantTx, { tenantId, projectId }: CostScope, ids: Array<string>) {
    if (!ids.length) {
      return { device: 0, point: 0, function: 0 };
    }
    const [devices] = await tx
      .select({ n: count() })
      .from(fieldDevices)
      .where(and(eq(fieldDevices.tenantId, tenantId), inArray(fieldDevices.controllerId, ids)));
    const [points] = await tx
      .select({ n: count() })
      .from(bacnetObjects)
      .where(and(eq(bacnetObjects.tenantId, tenantId), inArray(bacnetObjects.controllerId, ids)));
    const reports = await tx
      .selectDistinctOn([functionReports.controllerId], {
        n: sql<number>`jsonb_array_length(${functionReports.items})`,
      })
      .from(functionReports)
      .where(
        and(
          eq(functionReports.tenantId, tenantId),
          eq(functionReports.projectId, projectId),
          inArray(functionReports.controllerId, ids),
        ),
      )
      .orderBy(asc(functionReports.controllerId), desc(functionReports.version));
    return {
      device: devices?.n ?? 0,
      point: points?.n ?? 0,
      function: reports.reduce((n, t) => n + t.n, 0),
    };
  }
}
export function commercialEvent(
  tx: TenantTx,
  { tenantId, companyId: id, projectId }: CostScope,
  entity: "price_book" | "cost_estimate" | "customer_offer",
) {
  return recordLiveEvent(tx, {
    tenantId,
    entity,
    actorId: undefined,
    operation: "create",
    entityId: entity === "price_book" ? id : projectId,
    visibility:
      entity === "price_book"
        ? { kind: "price-book", id }
        : { kind: entity === "cost_estimate" ? "cost" : "offer", id, projectId },
  });
}

/** Version 0 bezeichnet die erste Fassung. */
export function expectedPreviousVersion(last: { version: number } | undefined, expected: number) {
  return (last?.version ?? 0) === expected;
}
