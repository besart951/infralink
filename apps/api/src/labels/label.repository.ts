import { and, desc, getTableColumns, eq, isNull, or } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { guarded } from "../db/guarded.ts";
import {
  tenantMembers,
  fieldDevices,
  labelProfiles,
  projectControlCabinets,
  projects,
} from "../db/schema/index.ts";
import { cabinetVisibility, projectVisibility } from "../db/visibility.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
export type LabelRow = typeof labelProfiles.$inferSelect;
function auditScope(projectId: string | null): { projectId?: string } {
  return projectId === null ? {} : { projectId };
}
export class LabelRepository {
  async openProject(tx: TenantTx, cabinetId: string, lock = false) {
    const q = tx
      .select({ id: projects.id, name: projects.name })
      .from(projectControlCabinets)
      .innerJoin(projects, eq(projects.id, projectControlCabinets.projectId))
      .where(
        and(eq(projectControlCabinets.controlCabinetId, cabinetId), eq(projects.status, "open")),
      );
    const [project] = await (lock ? q.for("share") : q);
    return project;
  }
  async holdDevice(tx: TenantTx, deviceId: string, controllerId: string) {
    const [row] = await tx
      .select({ id: fieldDevices.id })
      .from(fieldDevices)
      .where(and(eq(fieldDevices.id, deviceId), eq(fieldDevices.controllerId, controllerId)))
      .for("share");
    return row !== undefined;
  }
  list(tx: TenantTx, controllerId: string, projectId: string | undefined) {
    return tx
      .select({ ...getTableColumns(labelProfiles), actor: tenantMembers.displayName })
      .from(labelProfiles)
      .leftJoin(
        tenantMembers,
        and(
          eq(tenantMembers.tenantId, labelProfiles.tenantId),
          eq(tenantMembers.userId, labelProfiles.approvedBy),
        ),
      )
      .where(
        or(
          and(isNull(labelProfiles.projectId), isNull(labelProfiles.controllerId)),
          eq(labelProfiles.controllerId, controllerId),
          projectId === undefined ? undefined : eq(labelProfiles.projectId, projectId),
        ),
      )
      .orderBy(desc(labelProfiles.createdAt), desc(labelProfiles.version));
  }
  async publish(
    tx: TenantTx,
    ctx: TenantContext,
    cabinetId: string,
    values: Pick<LabelRow, "definition" | "controllerId" | "projectId" | "version"> & {
      familyId?: string;
    },
  ) {
    const { projectId, controllerId } = values;
    const saved = await guarded(tx, async (sp) => {
      const [row] = await sp
        .insert(labelProfiles)
        .values({ ...values, tenantId: ctx.tenantId, approvedBy: ctx.userId })
        .returning();
      if (!row) {
        throw new Error("Freigabe ohne gespeicherte Fassung.");
      }
      return row;
    });
    if (saved.ok) {
      const { id, familyId, version, definition } = saved.value;
      await recordChange(tx, {
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        ...auditScope(projectId),
        visibility: projectId
          ? projectVisibility(projectId)
          : controllerId
            ? cabinetVisibility(cabinetId)
            : { kind: "tenant" },
        operation: "create",
        entity: "label_profile",
        entityId: id,
        version,
        oldValues: undefined,
        newValues: {
          familyId,
          version,
          name: definition.name,
          purpose: definition.purpose,
          scope: definition.scope,
          source: definition.source,
          controllerId,
          projectId,
          parts: definition.parts.map((part) => JSON.stringify(part)),
        },
      });
    }
    return saved;
  }
}
