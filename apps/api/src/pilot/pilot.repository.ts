import type { PilotAction, PilotTarget } from "@infralink/domain";
import { controllerGaDevice, formatCabinetNumber } from "@infralink/domain";
import { and, asc, eq } from "drizzle-orm";
import { Injectable } from "@nestjs/common";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import {
  buildingGroups,
  projects,
  tenantMembers,
  companies,
  controlCabinets,
  pilotEntries as journal,
  projectControlCabinets as assignments,
  spsControllers as controllers,
} from "../db/schema/index.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";

function entry(row: typeof journal.$inferSelect) {
  return {
    code: row.code,
    version: row.version,
    action: row.action,
    createdAt: row.createdAt.toISOString(),
    author: row.author,
  };
}
export type PilotEntry = ReturnType<typeof entry>;

@Injectable()
export class PilotRepository {
  async access(tx: TenantTx, ctx: TenantContext, projectId: string, lock = false) {
    const query = tx
      .select({
        name: projects.name,
        status: projects.status,
        author: tenantMembers.displayName,
        userId: tenantMembers.userId,
        companyId: tenantMembers.companyId,
        companyType: companies.type,
        isAdmin: tenantMembers.isAdmin,
      })
      .from(projects)
      .innerJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, projects.tenantId), eq(tenantMembers.userId, ctx.userId)),
      )
      .innerJoin(
        companies,
        and(eq(companies.tenantId, projects.tenantId), eq(companies.id, tenantMembers.companyId)),
      )
      .where(and(eq(projects.tenantId, ctx.tenantId), eq(projects.id, projectId)));
    const [access] = await (lock ? query.for("share") : query);
    return access;
  }

  async targets(tx: TenantTx, tenantId: string, projectId: string, lock = false) {
    const query = tx
      .select({
        cabinetId: controlCabinets.id,
        buildingGroup: buildingGroups.number,
        firstPlant: controlCabinets.firstPlant,
        suffix: controlCabinets.suffix,
        id: controllers.id,
        letter: controllers.letter,
        deviceInstance: controllers.deviceInstance,
      })
      .from(assignments)
      .innerJoin(
        controlCabinets,
        and(
          eq(controlCabinets.tenantId, tenantId),
          eq(controlCabinets.id, assignments.controlCabinetId),
        ),
      )
      .innerJoin(
        buildingGroups,
        and(
          eq(buildingGroups.tenantId, tenantId),
          eq(buildingGroups.id, controlCabinets.buildingGroupId),
        ),
      )
      .innerJoin(
        controllers,
        and(
          eq(controllers.tenantId, tenantId),
          eq(controllers.controlCabinetId, controlCabinets.id),
        ),
      )
      .where(and(eq(assignments.tenantId, tenantId), eq(assignments.projectId, projectId)))
      .orderBy(
        asc(buildingGroups.number),
        asc(controlCabinets.firstPlant),
        asc(controlCabinets.suffix),
        asc(controllers.letter),
      );
    const rows = await (lock ? query.for("share") : query);
    const groups = new Map<
      string,
      {
        cabinetId: string;
        cabinetNumber: string;
        controllers: Array<PilotTarget["controllers"][number]>;
      }
    >();
    for (const row of rows) {
      const { cabinetId, buildingGroup, firstPlant, suffix } = row;
      const group = groups.get(cabinetId) ?? {
        cabinetId,
        cabinetNumber: formatCabinetNumber({ buildingGroup, firstPlant, suffix }),
        controllers: [],
      };
      group.controllers.push({
        id: row.id,
        name: controllerGaDevice(row.letter),
        deviceInstance: row.deviceInstance,
      });
      groups.set(cabinetId, group);
    }
    return [...groups.values()];
  }

  async entries(tx: TenantTx, tenantId: string, projectId: string, code?: string) {
    const rows = await tx
      .select()
      .from(journal)
      .where(
        and(
          eq(journal.tenantId, tenantId),
          eq(journal.projectId, projectId),
          code === undefined ? undefined : eq(journal.code, code),
        ),
      )
      .orderBy(asc(journal.code), asc(journal.version));
    return rows.map(entry);
  }

  async append(
    tx: TenantTx,
    ctx: TenantContext,
    data: {
      readonly projectId: string;
      readonly code: string;
      readonly version: number;
      readonly action: PilotAction;
      readonly author: string;
    },
  ) {
    const [saved] = await tx
      .insert(journal)
      .values({ ...data, tenantId: ctx.tenantId, createdBy: ctx.userId })
      .onConflictDoNothing()
      .returning();
    if (!saved) {
      return undefined;
    }
    await recordChange(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      projectId: data.projectId,
      visibility: { kind: "owner" },
      entity: "pilot_entry",
      entityId: saved.id,
      version: data.version,
      operation: "create",
      oldValues: undefined,
      newValues: { projectId: data.projectId, version: data.version, kind: data.action.kind },
    });
    return entry(saved);
  }
}
