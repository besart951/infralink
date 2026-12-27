import type { HandoverSheet } from "@infralink/domain";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import {
  spsHandovers as archive,
  comments,
  notificationClasses as classes,
  tenantMembers,
  projectSchematics as plans,
} from "../db/schema/index.ts";
import { cabinetVisibility, projectVisibility } from "../db/visibility.ts";
import type { EngineeringScope } from "../structure/engineering.repository.ts";

export type HandoverScope = Omit<EngineeringScope, "projectId"> & { projectId: string | null };
function scope({ tenantId, projectId, controllerId }: HandoverScope) {
  return and(
    eq(archive.tenantId, tenantId),
    eq(archive.controllerId, controllerId),
    projectId === null ? isNull(archive.projectId) : eq(archive.projectId, projectId),
  );
}
type Stored = typeof archive.$inferSelect;
function present({
  id,
  version,
  projectId,
  name,
  controllerName,
  projectName,
  revisionNumber,
  createdAt,
  sheets,
}: Stored) {
  return {
    id,
    version,
    projectId,
    name,
    controllerName,
    projectName,
    revisionNumber,
    sheets,
    savedAt: createdAt.toISOString(),
  };
}
export type HandoverArchive = ReturnType<typeof present>;

export class HandoversRepository {
  async latest(tx: TenantTx, key: HandoverScope) {
    const [last] = await tx
      .select({ version: archive.version })
      .from(archive)
      .where(scope(key))
      .orderBy(desc(archive.version))
      .limit(1);
    return last?.version ?? 0;
  }
  async history(tx: TenantTx, key: HandoverScope, all: boolean) {
    const list = await tx
      .select({
        id: archive.id,
        name: archive.name,
        version: archive.version,
        revisionNumber: archive.revisionNumber,
        projectId: archive.projectId,
        projectName: archive.projectName,
        controllerName: archive.controllerName,
        by: tenantMembers.displayName,
        createdAt: archive.createdAt,
      })
      .from(archive)
      .leftJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, key.tenantId), eq(tenantMembers.userId, archive.createdBy)),
      )
      .where(
        all
          ? and(eq(archive.tenantId, key.tenantId), eq(archive.controllerId, key.controllerId))
          : scope(key),
      )
      .orderBy(desc(archive.createdAt), desc(archive.version));
    return list.map(({ createdAt, by, ...row }) => ({
      ...row,
      savedAt: createdAt.toISOString(),
      by: by ?? "Ehemaliges Mitglied",
    }));
  }
  /** FA-822 · Nur Blätter der geprüften, berechtigten Stände für offene Befunde und Pflichtmengen. */
  async bases(tx: TenantTx, key: HandoverScope, ids: Array<string>) {
    if (!ids.length) {
      return [];
    }
    return tx
      .select({ id: archive.id, sheets: archive.sheets })
      .from(archive)
      .where(
        and(
          eq(archive.tenantId, key.tenantId),
          eq(archive.controllerId, key.controllerId),
          inArray(archive.id, ids),
        ),
      );
  }
  async read(tx: TenantTx, key: HandoverScope, version: number) {
    const [row] = await tx
      .select()
      .from(archive)
      .where(and(scope(key), eq(archive.version, version)));
    return row ? present(row) : null;
  }
  async append(
    tx: TenantTx,
    key: HandoverScope,
    cabinetId: string,
    actorId: string,
    body: {
      name: string;
      projectName: string;
      controllerName: string;
      version: number;
      revisionNumber: number | null;
      sheets: Array<HandoverSheet>;
    },
  ) {
    const [row] = await tx
      .insert(archive)
      .values({ ...key, ...body, createdBy: actorId })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      return null;
    }
    await recordChange(tx, {
      tenantId: key.tenantId,
      actorId,
      ...(key.projectId
        ? { projectId: key.projectId, visibility: projectVisibility(key.projectId) }
        : { visibility: cabinetVisibility(cabinetId) }),
      operation: "create",
      entity: "sps_handover",
      entityId: row.id,
      version: row.version,
      oldValues: undefined,
      newValues: {
        controllerId: key.controllerId,
        version: row.version,
        name: row.name,
        revisionNumber: row.revisionNumber,
        rows: body.sheets.map((s) => s.name + " · " + s.rows.length),
      },
    });
    return present(row);
  }

  openComments(tx: TenantTx, key: HandoverScope) {
    return tx
      .select({ id: comments.id, target: comments.targetName, text: comments.text })
      .from(comments)
      .where(
        and(
          eq(comments.tenantId, key.tenantId),
          eq(comments.controllerId, key.controllerId),
          eq(comments.status, "open"),
        ),
      )
      .orderBy(asc(comments.id));
  }
  async alarms(tx: TenantTx, tenantId: string, catalogs: Array<string>) {
    if (!catalogs.length) {
      return [];
    }
    return tx
      .select({
        catalogId: classes.catalogVersionId,
        number: classes.number,
        name: classes.name,
        category: classes.category,
      })
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), inArray(classes.catalogVersionId, catalogs)));
  }
  /** Ein zurückgestellter Fall hat noch kein Ziel. Nur der damalige Link legt die SPS fest. */
  async origins(tx: TenantTx, key: EngineeringScope) {
    return tx
      .select({ id: plans.id, links: plans.links, revisionLog: plans.revisionLog })
      .from(plans)
      .where(
        and(
          eq(plans.tenantId, key.tenantId),
          eq(plans.projectId, key.projectId),
          eq(plans.status, "archived"),
        ),
      );
  }
}
