import { and, asc, desc, eq } from "drizzle-orm";
import type { FunctionItem } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import {
  bacnetObjects as objects,
  tenantMembers,
  functionReports as reports,
} from "../db/schema/index.ts";
import { projectVisibility } from "../db/visibility.ts";
import type { EngineeringScope } from "../structure/engineering.repository.ts";

function scope({ tenantId, controllerId, projectId }: EngineeringScope) {
  return and(
    eq(reports.tenantId, tenantId),
    eq(reports.controllerId, controllerId),
    eq(reports.projectId, projectId),
  );
}
type ReportRow = typeof reports.$inferSelect;
function asReport({
  id,
  version,
  createdAt,
  projectId,
  projectName,
  controllerName,
  items,
}: ReportRow) {
  return {
    id,
    version,
    savedAt: createdAt.toISOString(),
    projectId,
    projectName,
    controllerName,
    items,
  };
}
export type FunctionReport = ReturnType<typeof asReport>;

export class FunctionsRepository {
  points(tx: TenantTx, tenantId: string, controllerId: string) {
    return tx
      .select({
        id: objects.id,
        deviceId: objects.fieldDeviceId,
        name: objects.objectName,
        version: objects.version,
      })
      .from(objects)
      .where(and(eq(objects.tenantId, tenantId), eq(objects.controllerId, controllerId)))
      .orderBy(asc(objects.objectName));
  }
  async report(tx: TenantTx, key: EngineeringScope, version?: number) {
    const [row] = await tx
      .select()
      .from(reports)
      .where(and(scope(key), version === undefined ? undefined : eq(reports.version, version)))
      .orderBy(desc(reports.version))
      .limit(1);
    return row ? asReport(row) : null;
  }
  async history(tx: TenantTx, key: EngineeringScope) {
    const rows = await tx
      .select({ version: reports.version, at: reports.createdAt, by: tenantMembers.displayName })
      .from(reports)
      .leftJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, key.tenantId), eq(tenantMembers.userId, reports.createdBy)),
      )
      .where(scope(key))
      .orderBy(desc(reports.version));
    return rows.map((r) => ({
      version: r.version,
      at: r.at.toISOString(),
      by: r.by ?? "Ehemaliges Mitglied",
    }));
  }
  async append(
    tx: TenantTx,
    key: EngineeringScope,
    actorId: string,
    previous: FunctionReport | null,
    body: {
      projectName: string;
      controllerName: string;
      version: number;
      items: Array<FunctionItem>;
    },
  ) {
    const [row] = await tx
      .insert(reports)
      .values({ ...key, ...body, createdBy: actorId })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      return null;
    }
    await recordChange(tx, {
      tenantId: key.tenantId,
      actorId,
      projectId: key.projectId,
      visibility: projectVisibility(key.projectId),
      operation: "create",
      entity: "function_report",
      entityId: row.id,
      version: row.version,
      oldValues: previous
        ? {
            controllerId: key.controllerId,
            version: previous.version,
            items: JSON.stringify(previous.items),
          }
        : undefined,
      newValues: {
        controllerId: key.controllerId,
        version: row.version,
        items: JSON.stringify(row.items),
        blocks: row.items.map((x) => x.blockId),
      },
    });
    return asReport(row);
  }
}
