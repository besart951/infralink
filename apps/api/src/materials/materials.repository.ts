import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { MaterialLine, MaterialTotal } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import {
  tenantMembers,
  materialReports as reports,
  hardwarePlans as plans,
  spsControllers as ctrl,
  controlCabinets as cabinets,
  buildingGroups as groups,
  projectControlCabinets as scope,
} from "../db/schema/index.ts";
import { projectVisibility } from "../db/visibility.ts";
import { controllerName } from "../structure/engineering.repository.ts";

export type MaterialScope = { tenantId: string; projectId: string };
function where({ tenantId, projectId }: MaterialScope) {
  return and(eq(reports.tenantId, tenantId), eq(reports.projectId, projectId));
}
function asReport({
  id,
  createdAt,
  projectName,
  projectId,
  lines,
  version,
  name,
  totals,
}: typeof reports.$inferSelect) {
  return {
    id,
    projectId,
    projectName,
    version,
    name,
    lines,
    totals,
    savedAt: createdAt.toISOString(),
  };
}
export type MaterialReport = ReturnType<typeof asReport>;

export class MaterialsRepository {
  async modules(tx: TenantTx, { tenantId, projectId }: MaterialScope, lock: boolean) {
    const query = tx
      .select({
        id: ctrl.id,
        letter: ctrl.letter,
        group: groups.number,
        plant: cabinets.firstPlant,
        suffix: cabinets.suffix,
      })
      .from(ctrl)
      .innerJoin(scope, eq(scope.controlCabinetId, ctrl.controlCabinetId))
      .innerJoin(cabinets, eq(cabinets.id, ctrl.controlCabinetId))
      .innerJoin(groups, eq(groups.id, cabinets.buildingGroupId))
      .where(and(eq(ctrl.tenantId, tenantId), eq(scope.projectId, projectId)))
      .orderBy(asc(ctrl.id));
    const controllers = await (lock ? query.for("share") : query);
    if (!controllers.length) {
      return [];
    }
    const names = new Map(controllers.map((c) => [c.id, controllerName(c, c.letter)]));
    const rows = await tx
      .selectDistinctOn([plans.controllerId], {
        controllerId: plans.controllerId,
        version: plans.version,
        modules: plans.modules,
      })
      .from(plans)
      .where(and(eq(plans.tenantId, tenantId), inArray(plans.controllerId, [...names.keys()])))
      .orderBy(asc(plans.controllerId), desc(plans.version));
    return rows.flatMap((r) =>
      r.modules.map((m) => ({
        id: r.controllerId + "/" + m.id,
        kind: "module" as const,
        version: r.version,
        controllerId: r.controllerId,
        label: [names.get(r.controllerId), m.slot, m.label].join(" · "),
      })),
    );
  }
  versions(tx: TenantTx, key: MaterialScope) {
    return tx
      .select({ id: reports.id, name: reports.name, version: reports.version })
      .from(reports)
      .where(where(key))
      .orderBy(desc(reports.version));
  }
  async totals(tx: TenantTx, key: MaterialScope, id: string) {
    const [row] = await tx
      .select({ totals: reports.totals })
      .from(reports)
      .where(and(where(key), eq(reports.id, id)));
    return row?.totals;
  }
  async report(tx: TenantTx, key: MaterialScope, version?: number) {
    const [row] = await tx
      .select()
      .from(reports)
      .where(and(where(key), version === undefined ? undefined : eq(reports.version, version)))
      .orderBy(desc(reports.version))
      .limit(1);
    return row ? asReport(row) : null;
  }
  async history(tx: TenantTx, key: MaterialScope) {
    const rows = await tx
      .select({
        version: reports.version,
        name: reports.name,
        at: reports.createdAt,
        by: tenantMembers.displayName,
      })
      .from(reports)
      .leftJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, key.tenantId), eq(tenantMembers.userId, reports.createdBy)),
      )
      .where(where(key))
      .orderBy(desc(reports.version));
    return rows.map((r) => ({ ...r, at: r.at.toISOString(), by: r.by ?? "Ehemaliges Mitglied" }));
  }
  async append(
    tx: TenantTx,
    key: MaterialScope,
    actorId: string,
    previous: MaterialReport | null,
    body: {
      name: string;
      version: number;
      projectName: string;
      lines: Array<MaterialLine>;
      totals: Array<MaterialTotal>;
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
    const audit = (r: MaterialReport) => ({
      name: r.name,
      version: r.version,
      lines: JSON.stringify(r.lines),
    });
    const report = asReport(row);
    await recordChange(tx, {
      ...key,
      actorId,
      visibility: projectVisibility(key.projectId),
      operation: "create",
      entity: "material_report",
      entityId: row.id,
      version: row.version,
      oldValues: previous ? audit(previous) : undefined,
      newValues: audit(report),
    });
    return report;
  }
}
