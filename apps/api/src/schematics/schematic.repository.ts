import { planDelta, planRowLabels } from "@infralink/domain";
import type { Schematic } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import {
  auditLog,
  tenantMembers,
  projects,
  projectControlCabinets,
  controlCabinets,
  spsControllers,
  plants,
  buildingGroups,
  iwsCodes,
  mstpDevices,
  fieldDevices as devices,
  bacnetObjects as objects,
  projectSchematics as plans,
} from "../db/schema/index.ts";
import type { PlanCase, SeriesHeading, SchematicLink } from "../db/schema/schematics.ts";
import { projectVisibility } from "../db/visibility.ts";
import type { Actor } from "../structure/actor.ts";

const summary = { id: plans.id, version: plans.version, fileName: plans.fileName };
const revisionColumns = {
  seriesId: plans.seriesId,
  heading: plans.heading,
  status: plans.status,
  revisionIndex: plans.revisionIndex,
  updatedAt: plans.updatedAt,
};
type Heading = Pick<typeof plans.$inferSelect, keyof typeof revisionColumns | "fileName">;
export function planRevision(row: Heading) {
  return {
    seriesId: row.seriesId,
    status: row.status,
    index: row.revisionIndex,
    updatedAt: row.updatedAt.toISOString(),
    ...(row.heading ?? { number: "", title: row.fileName.replace(/\.pdf$/i, ""), trade: "" }),
  };
}
type RevisionUpdate = {
  status?: typeof plans.$inferSelect.status;
  cases?: ReadonlyArray<PlanCase>;
  frozenLinks?: unknown;
  revisionLog?: ReadonlyArray<string>;
};
const detail = {
  ...revisionColumns,
  initialDrawing: plans.initialDrawing,
  frozenLinks: plans.frozenLinks,
  cases: plans.cases,
  revisionLog: plans.revisionLog,
  ...summary,
  projectId: plans.projectId,
  drawing: plans.drawing,
  links: plans.links,
};
export type PlanRow = Pick<typeof plans.$inferSelect, keyof typeof detail>;
const byProject = (projectId: string, id: string) =>
  and(eq(plans.projectId, projectId), eq(plans.id, id));

function audit(plan: PlanRow, fields: Record<string, string>, rows: ReadonlySet<string>) {
  return {
    fields,
    labels: planRowLabels(plan.drawing, rows),
    version: plan.version,
    series: plan.seriesId,
    index: plan.revisionIndex,
    status: plan.status,
    decisions: plan.revisionLog,
    cases: plan.cases.map((c) => JSON.stringify(c)),
    positions: plan.drawing.positions.map((p) => p.id),
    rooms: plan.drawing.rooms.length,
    zones: plan.drawing.zones.length,
    links: plan.links.map((l) => l.positionId + " → " + l.deviceId),
  };
}

@Injectable()
export class SchematicRepository {
  /** FA-704 · Nur nach Prüfung der Projektrolle. Ältere Stände per Cursor, immer ohne Datei. */
  async history(tx: TenantTx, id: string, before?: number) {
    const limit = 5;
    const rows = await tx
      .select({
        id: auditLog.id,
        at: auditLog.at,
        by: tenantMembers.displayName,
        old: auditLog.oldValues,
        current: auditLog.newValues,
      })
      .from(auditLog)
      .leftJoin(
        tenantMembers,
        and(
          eq(tenantMembers.tenantId, auditLog.tenantId),
          eq(tenantMembers.userId, auditLog.actorId),
        ),
      )
      .where(
        and(
          eq(auditLog.entity, "project_schematic"),
          eq(auditLog.entityId, id),
          before === undefined ? undefined : lt(auditLog.id, before),
        ),
      )
      .orderBy(desc(auditLog.id))
      .limit(limit + 1);
    const entries = rows.slice(0, limit).map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      by: row.by,
      version: row.current?.version,
      before: row.old?.fields ?? {},
      after: row.current?.fields ?? {},
      previousLabels: row.old?.labels ?? {},
      labels: row.current?.labels ?? {},
    }));
    return { entries, next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
  }

  /** Die Zuordnung zum Schrank darf sich während der Bestätigung nicht ändern. */
  async hasController(tx: TenantTx, projectId: string, controllerId: string) {
    const [row] = await tx
      .select({ id: spsControllers.id })
      .from(spsControllers)
      .innerJoin(
        projectControlCabinets,
        eq(projectControlCabinets.controlCabinetId, spsControllers.controlCabinetId),
      )
      .where(
        and(eq(spsControllers.id, controllerId), eq(projectControlCabinets.projectId, projectId)),
      )
      .for("share", { of: projectControlCabinets });
    return !!row;
  }
  async existing(tx: TenantTx, id: string, controllerId: string, plantId: string) {
    const [device] = await tx
      .select({ id: devices.id, version: devices.version })
      .from(devices)
      .where(
        and(
          eq(devices.id, id),
          eq(devices.controllerId, controllerId),
          eq(devices.plantId, plantId),
        ),
      )
      .for("share");
    return device;
  }

  /** Nur den lokalen Anzeigenamen auflösen. Ausgeschiedene Mitglieder bleiben anonym. */
  async confirmationNames(tx: TenantTx, links: ReadonlyArray<SchematicLink>) {
    const rows = await tx
      .select({ id: tenantMembers.userId, name: tenantMembers.displayName })
      .from(tenantMembers)
      .where(inArray(tenantMembers.userId, [...new Set(links.map((l) => l.userId))]));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** FA-812 · Vor dem ersten Lesen des Archivs sämtliche Geräte und Schrankzuordnungen
   * gemeinsam sperren. Objektänderungen passieren immer über das versionierte Feldgerät. */
  async lockSnapshot(tx: TenantTx, tenantId: string, projectId: string, ids: Array<string>) {
    if (!ids.length) {
      return;
    }
    await tx
      .select({ id: devices.id })
      .from(devices)
      .innerJoin(spsControllers, eq(spsControllers.id, devices.controllerId))
      .innerJoin(
        projectControlCabinets,
        eq(projectControlCabinets.controlCabinetId, spsControllers.controlCabinetId),
      )
      .innerJoin(plants, eq(plants.id, devices.plantId))
      .where(
        and(
          eq(devices.tenantId, tenantId),
          eq(projectControlCabinets.projectId, projectId),
          inArray(devices.id, ids),
        ),
      )
      .orderBy(devices.id)
      .for("share", { of: [devices, spsControllers, projectControlCabinets, plants] });
  }
  /** FA-805 · Keine fremden Geräte ausgeben, auch wenn der Schrank später das Projekt wechselt. */
  async equipment(
    tx: TenantTx,
    tenantId: string,
    projectId: string,
    ids?: Array<string>,
    lock = false,
  ) {
    const rows = tx
      .select({
        id: devices.id,
        version: devices.version,
        controllerId: devices.controllerId,
        plantId: devices.plantId,
        systemPart: devices.systemPart,
        apparatus: devices.apparatus,
        position: devices.position,
        roomNumber: devices.roomNumber,
        roomNumberConfirmed: devices.roomNumberConfirmed,
        bmk: devices.bmk,
        templatePattern: devices.templatePattern,
        templateVersion: devices.templateVersion,
        projectTemplateId: devices.projectTemplateId,
        controllerLetter: spsControllers.letter,
        controllerDescription: spsControllers.description,
        mstpLetter: mstpDevices.letter,
        mstpType: mstpDevices.deviceTypeLetter,
        plantCode: plants.code,
        plantName: plants.name,
        buildingGroup: buildingGroups.number,
        iwsLetter: iwsCodes.letter,
        iwsNumber: iwsCodes.number,
      })
      .from(devices)
      .innerJoin(spsControllers, eq(spsControllers.id, devices.controllerId))
      .innerJoin(
        projectControlCabinets,
        eq(projectControlCabinets.controlCabinetId, spsControllers.controlCabinetId),
      )
      .innerJoin(plants, eq(plants.id, devices.plantId))
      .innerJoin(controlCabinets, eq(controlCabinets.id, plants.controlCabinetId))
      .innerJoin(buildingGroups, eq(buildingGroups.id, controlCabinets.buildingGroupId))
      .leftJoin(iwsCodes, eq(iwsCodes.id, controlCabinets.iwsCodeId))
      .leftJoin(mstpDevices, eq(mstpDevices.id, devices.mstpDeviceId))
      .where(
        and(
          eq(projectControlCabinets.projectId, projectId),
          eq(devices.tenantId, tenantId),
          eq(projectControlCabinets.tenantId, tenantId),
          ids ? inArray(devices.id, ids) : undefined,
        ),
      )
      .orderBy(devices.id);
    return lock
      ? rows.for("share", { of: [devices, spsControllers, projectControlCabinets, plants] })
      : rows;
  }
  async linked(tx: TenantTx, tenantId: string, projectId: string, ids: Array<string>) {
    const rows = await this.equipment(tx, tenantId, projectId, ids);
    const points = await tx
      .select({
        fieldDeviceId: objects.fieldDeviceId,
        id: objects.id,
        type: objects.type,
        address: objects.address,
        objectName: objects.objectName,
        description: objects.description,
        unit: objects.unit,
        origin: objects.origin,
        bmk: objects.bmk,
        hwPoints: { DO: objects.hwDo, AO: objects.hwAo, DI: objects.hwDi, AI: objects.hwAi },
      })
      .from(objects)
      .where(
        inArray(
          objects.fieldDeviceId,
          rows.map((d) => d.id),
        ),
      )
      .orderBy(objects.objectName);
    const byDevice = new Map<string, typeof points>();
    for (const p of points) {
      const current = byDevice.get(p.fieldDeviceId);
      if (current) {
        current.push(p);
      } else {
        byDevice.set(p.fieldDeviceId, [p]);
      }
    }
    return rows.map((row) => ({ ...row, objects: byDevice.get(row.id) ?? [] }));
  }
  async list(tx: TenantTx, projectId: string) {
    const rows = await tx
      .select({ ...summary, ...revisionColumns, cases: plans.cases })
      .from(plans)
      .where(eq(plans.projectId, projectId))
      .orderBy(desc(plans.updatedAt), plans.id);
    return {
      plans: rows.map(({ id, version, fileName }) => ({ id, version, fileName })),
      revisions: rows.map((r) => ({
        id: r.id,
        ...planRevision(r),
        openCases: r.cases.filter((c) => c.action === "defer").length,
      })),
    };
  }
  async active(tx: TenantTx, tenantId: string, projectId: string, lock = false) {
    const query = tx
      .select({
        ...revisionColumns,
        id: plans.id,
        version: plans.version,
        fileName: plans.fileName,
        links: plans.links,
        cases: plans.cases,
        revisionLog: plans.revisionLog,
        drawing: plans.drawing,
      })
      .from(plans)
      .where(
        and(
          eq(plans.tenantId, tenantId),
          eq(plans.projectId, projectId),
          eq(plans.status, "active"),
        ),
      )
      .orderBy(plans.id);
    return lock ? query.for("share") : query;
  }
  /** FA-814 · Nur Fundstellen mit heute berechtigter Geräte- und Projektzuordnung. */
  async sites(
    tx: TenantTx,
    tenantId: string,
    deviceId: string,
    allowed: ReadonlyArray<string> | undefined,
  ) {
    if (allowed?.length === 0) {
      return [];
    }
    return tx
      .select({
        ...revisionColumns,
        id: plans.id,
        projectId: plans.projectId,
        projectName: projects.name,
        fileName: plans.fileName,
        links: plans.links,
        drawing: plans.drawing,
      })
      .from(plans)
      .innerJoin(projects, eq(projects.id, plans.projectId))
      .innerJoin(projectControlCabinets, eq(projectControlCabinets.projectId, plans.projectId))
      .innerJoin(
        spsControllers,
        eq(spsControllers.controlCabinetId, projectControlCabinets.controlCabinetId),
      )
      .innerJoin(
        devices,
        and(eq(devices.controllerId, spsControllers.id), eq(devices.id, deviceId)),
      )
      .where(
        and(
          eq(plans.tenantId, tenantId),
          eq(devices.tenantId, tenantId),
          allowed
            ? and(eq(projects.status, "open"), inArray(plans.projectId, [...allowed]))
            : undefined,
          sql`${plans.links} @> ${JSON.stringify([{ deviceId }])}::jsonb`,
        ),
      )
      .orderBy(desc(plans.updatedAt), plans.id);
  }
  async existsIndex(
    tx: TenantTx,
    tenantId: string,
    projectId: string,
    seriesId: string,
    idx: string,
  ) {
    const rows = await tx
      .select({ id: plans.id })
      .from(plans)
      .where(
        and(
          eq(plans.projectId, projectId),
          eq(plans.tenantId, tenantId),
          eq(plans.seriesId, seriesId),
          sql`lower(${plans.revisionIndex})=lower(${idx})`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  }
  async file(tx: TenantTx, projectId: string, id: string) {
    const [row] = await tx
      .select({ original: plans.original })
      .from(plans)
      .where(byProject(projectId, id));
    return row?.original;
  }
  async find(tx: TenantTx, projectId: string, id: string, lock = false) {
    const query = tx.select(detail).from(plans).where(byProject(projectId, id));
    const [row] = await (lock ? query.for("update") : query);
    return row;
  }
  async insert(
    tx: TenantTx,
    actor: Actor,
    projectId: string,
    fileName: string,
    original: Buffer,
    drawing: Schematic,
    heading: SeriesHeading | null,
    revisionIndex: string,
    parent?: PlanRow,
  ) {
    const [row] = await tx
      .insert(plans)
      .values({
        tenantId: actor.tenantId,
        projectId,
        fileName,
        original,
        drawing,
        initialDrawing: drawing,
        heading,
        revisionIndex,
        seriesId: parent?.seriesId,
        status: parent ? "review" : "active",
      })
      .returning(detail);
    if (!row) {
      throw new Error("Plan nicht gespeichert");
    }
    await this.record(tx, actor, row);
    return { id: row.id, version: row.version };
  }
  async update(
    tx: TenantTx,
    actor: Actor,
    before: PlanRow,
    drawing: Schematic,
    links: ReadonlyArray<SchematicLink>,
    revision: RevisionUpdate = {},
  ) {
    const [row] = await tx
      .update(plans)
      .set({ drawing, links, ...revision, version: before.version + 1, updatedAt: new Date() })
      .where(and(byProject(before.projectId, before.id), eq(plans.version, before.version)))
      .returning(detail);
    if (!row) {
      throw new Error("Gesperrter Plan nicht verfügbar");
    }
    await this.record(tx, actor, row, before);
    return { id: row.id, version: row.version };
  }
  private record(tx: TenantTx, actor: Actor, row: PlanRow, before?: PlanRow) {
    const delta = planDelta(
      before?.drawing ?? { pages: [], rooms: [], zones: [], positions: [] },
      row.drawing,
    );
    if (row.status !== before?.status) {
      if (before) {
        delta.before["revision:status"] = JSON.stringify(before.status);
      }
      delta.after["revision:status"] = JSON.stringify(row.status);
      delta.after["revision:index"] = JSON.stringify(row.revisionIndex);
      if (row.revisionLog.length) {
        delta.after["revision:choices"] = JSON.stringify(row.revisionLog);
      }
    }
    if (before && JSON.stringify(row.cases) !== JSON.stringify(before.cases)) {
      delta.before["revision:cases"] = JSON.stringify(before.cases);
      delta.after["revision:cases"] = JSON.stringify(row.cases);
    }
    const previous = new Map(before?.links.map((l) => [l.positionId, l]));
    const current = new Map(row.links.map((l) => [l.positionId, l]));
    for (const id of new Set([...previous.keys(), ...current.keys()])) {
      const from = previous.get(id),
        to = current.get(id);
      if (from?.deviceId === to?.deviceId) {
        continue;
      }
      const prefix = "position:" + id;
      delta.rows.add(prefix);
      if (from) {
        delta.before[prefix + ":device"] = JSON.stringify({
          deviceId: from.deviceId,
          kind: from.kind,
        });
      }
      if (to) {
        delta.after[prefix + ":device"] = JSON.stringify({ deviceId: to.deviceId, kind: to.kind });
      }
    }
    return recordChange(tx, {
      ...actor,
      projectId: row.projectId,
      visibility: projectVisibility(row.projectId),
      entity: "project_schematic",
      entityId: row.id,
      operation: before ? "update" : "create",
      version: row.version,
      oldValues: before ? audit(before, delta.before, delta.rows) : undefined,
      newValues: audit(row, delta.after, delta.rows),
    });
  }
}
