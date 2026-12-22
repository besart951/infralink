import type { ControllerStatus } from "@infralink/domain";
import { cabinetVisibility, visibilityOfController } from "../db/visibility.ts";
import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import type { AuditValues } from "../db/schema/audit-values.ts";
import {
  controlCabinets,
  controllerPlants,
  mstpDevices,
  spsControllers,
  tenants,
} from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

export type ControllerRow = typeof spsControllers.$inferSelect;
export type MstpRow = typeof mstpDevices.$inferSelect;

/** Kopfdaten eines Controllers, normiert gespeichert (FA-207). */
export type ControllerHeader = {
  readonly description: string;
  readonly location: string;
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly gateway: string;
  readonly vlan: string | null;
};

function audit(row: ControllerRow): AuditValues {
  return {
    letter: row.letter,
    deviceInstance: row.deviceInstance,
    description: row.description,
    location: row.location,
    ipAddress: row.ipAddress,
    subnetMask: row.subnetMask,
    gateway: row.gateway,
    vlan: row.vlan,
  };
}

/** SPS-Controller eines Schaltschranks mit gesteuerten Anlagen (FA-205 bis FA-208, PR-21). */
export class ControllerRepository {
  async listByCabinet(
    tx: TenantTx,
    controlCabinetId: string,
    tenantId: string,
  ): Promise<ReadonlyArray<ControllerRow>> {
    return tx
      .select()
      .from(spsControllers)
      .where(
        and(
          eq(spsControllers.tenantId, tenantId),
          eq(spsControllers.controlCabinetId, controlCabinetId),
        ),
      )
      .orderBy(asc(spsControllers.letter));
  }

  /** FA-204, FA-208: Alle betroffenen SPS in derselben Reihenfolge sperren, bevor Namen oder Zuordnungen geändert werden. */
  async statesForCabinets(
    tx: TenantTx,
    tenantId: string,
    cabinetIds: ReadonlyArray<string>,
    mode: "read" | "update",
    controllerIds?: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<Pick<ControllerRow, "id" | "status" | "version">>> {
    if (cabinetIds.length === 0 || controllerIds?.length === 0) {
      return [];
    }
    const query = tx
      .select({
        id: spsControllers.id,
        status: spsControllers.status,
        version: spsControllers.version,
      })
      .from(spsControllers)
      .where(
        and(
          eq(spsControllers.tenantId, tenantId),
          inArray(spsControllers.controlCabinetId, [...cabinetIds]),
          controllerIds ? inArray(spsControllers.id, [...controllerIds]) : undefined,
        ),
      )
      .orderBy(asc(spsControllers.id));
    return mode === "update" ? query.for("update") : query;
  }

  async find(tx: TenantTx, id: string, tenantId: string): Promise<ControllerRow | undefined> {
    const [row] = await tx
      .select()
      .from(spsControllers)
      .where(and(eq(spsControllers.tenantId, tenantId), eq(spsControllers.id, id)));
    return row;
  }

  /**
   * Controller lesen und bis zum Ende der Transaktion sperren: `share` für Schreibvorgänge an Feldgeräten,
   * `update` für Statusübergänge. So hält eine Revision genau den Stand fest, unter dem der Status wechselt.
   */
  async findLocked(
    tx: TenantTx,
    id: string,
    tenantId: string,
    mode: "share" | "update",
  ): Promise<ControllerRow | undefined> {
    const query = tx
      .select()
      .from(spsControllers)
      .where(and(eq(spsControllers.tenantId, tenantId), eq(spsControllers.id, id)));
    const [row] = await (mode === "share" ? query.for("share") : query.for("update"));
    return row;
  }

  /** PR-01 · Der Schrankzusatz gehört nicht zum Device Name. Nur die belegten Buchstaben
   * für diesen Namensstamm zurückgeben, keine Angaben zu anderen Projekten. */
  async occupiedDeviceLetters(
    tx: TenantTx,
    tenantId: string,
    cabinet: {
      readonly id?: string | undefined;
      readonly buildingGroupId: string | null;
      readonly iwsCodeId: string | null;
      readonly firstPlant: number;
    },
  ): Promise<ReadonlySet<string>> {
    const rows = await tx
      .select({ letter: spsControllers.letter })
      .from(controlCabinets)
      .innerJoin(tenants, eq(tenants.id, controlCabinets.tenantId))
      .innerJoin(spsControllers, eq(spsControllers.controlCabinetId, controlCabinets.id))
      .where(
        and(
          eq(controlCabinets.tenantId, tenantId),
          eq(spsControllers.tenantId, tenantId),
          sql`public.sps_device_scope(${tenants.namingScheme},${controlCabinets.buildingGroupId},${controlCabinets.iwsCodeId},${controlCabinets.firstPlant}) =
              public.sps_device_scope(${tenants.namingScheme},${cabinet.buildingGroupId}::uuid,${cabinet.iwsCodeId}::uuid,${cabinet.firstPlant}::integer)`,
          cabinet.id === undefined ? undefined : ne(controlCabinets.id, cabinet.id),
        ),
      );
    return new Set(rows.map((row) => row.letter));
  }

  /** PR-11: Nur die Belegung der geprüften IP melden. Fremde Projekt- und Schrankdaten bleiben privat. */
  async ipTaken(
    tx: TenantTx,
    tenantId: string,
    address: string,
    exceptId: string,
  ): Promise<boolean> {
    const [match] = await tx
      .select({ id: spsControllers.id })
      .from(spsControllers)
      .where(
        and(
          eq(spsControllers.tenantId, tenantId),
          ne(spsControllers.id, exceptId),
          eq(spsControllers.ipAddress, address),
        ),
      )
      .limit(1);
    return match !== undefined;
  }

  /** Belegte Device Instances im Mandanten, für Vorschlag und PR-09. */
  async instanceTaken(
    tx: TenantTx,
    deviceInstance: number,
    tenantId: string,
    exceptId?: string,
  ): Promise<boolean> {
    const rows = await tx
      .select({ id: spsControllers.id })
      .from(spsControllers)
      .where(
        and(
          eq(spsControllers.tenantId, tenantId),
          eq(spsControllers.deviceInstance, deviceInstance),
        ),
      );
    return rows.some((row) => row.id !== exceptId);
  }

  async plantIds(
    tx: TenantTx,
    controllerIds: ReadonlyArray<string>,
    tenantId: string,
  ): Promise<ReadonlyMap<string, ReadonlyArray<string>>> {
    const result = new Map<string, Array<string>>();
    if (controllerIds.length === 0) {
      return result;
    }
    const rows = await tx
      .select({ controllerId: controllerPlants.controllerId, plantId: controllerPlants.plantId })
      .from(controllerPlants)
      .where(
        and(
          eq(controllerPlants.tenantId, tenantId),
          inArray(controllerPlants.controllerId, [...controllerIds]),
        ),
      );
    for (const row of rows) {
      result.set(row.controllerId, [...(result.get(row.controllerId) ?? []), row.plantId]);
    }
    return result;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: ControllerHeader & {
      readonly controlCabinetId: string;
      readonly letter: string;
      readonly deviceInstance: number;
    },
  ): Promise<Result<ControllerRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(spsControllers)
        .values({ tenantId: actor.tenantId, ...values })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [row] = inserted.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: cabinetVisibility(row.controlCabinetId),
      entity: "sps_controller",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: audit(row),
    });
    return ok(row);
  }

  async update(
    tx: TenantTx,
    actor: Actor,
    before: ControllerRow,
    expectedVersion: number,
    values: ControllerHeader & { readonly deviceInstance: number },
  ): Promise<Result<ControllerRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(spsControllers)
        .set({ ...values, version: sql`${spsControllers.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(
            eq(spsControllers.tenantId, actor.tenantId),
            eq(spsControllers.id, before.id),
            eq(spsControllers.version, expectedVersion),
          ),
        )
        .returning(),
    );
    if (!updated.ok) {
      return updated;
    }
    const [row] = updated.value;
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: cabinetVisibility(row.controlCabinetId),
      entity: "sps_controller",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: audit(before),
      newValues: audit(row),
    });
    return ok(row);
  }

  /** Statusübergang (FA-701); die Prüfung von Rolle, Übergang und Prüfregeln liegt beim Aufrufer. */
  async setStatus(
    tx: TenantTx,
    actor: Actor,
    before: ControllerRow,
    expectedVersion: number,
    status: ControllerStatus,
  ): Promise<Result<ControllerRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const [row] = await tx
      .update(spsControllers)
      .set({ status, version: sql`${spsControllers.version} + 1`, updatedAt: sql`now()` })
      .where(
        and(
          eq(spsControllers.tenantId, actor.tenantId),
          eq(spsControllers.id, before.id),
          eq(spsControllers.version, expectedVersion),
        ),
      )
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: cabinetVisibility(row.controlCabinetId),
      entity: "sps_controller",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { status: before.status },
      newValues: { status: row.status },
    });
    return ok(row);
  }

  /**
   * Setzt die gesteuerten Anlagen. Nur Anlagen desselben Schaltschranks (FA-208, FK); eine Anlage mit Feldgeräten
   * dieses Controllers lässt sich nicht entfernen (FK von field_device).
   */
  async setPlants(
    tx: TenantTx,
    actor: Actor,
    controller: ControllerRow,
    plantIds: ReadonlyArray<string>,
    mode: "initial" | "update",
    current: ReadonlyArray<string>,
  ): Promise<Result<undefined, WriteError>> {
    const before = new Set(current);
    const after = new Set(plantIds);
    const added = [...after].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !after.has(id));
    if (added.length === 0 && removed.length === 0) {
      return ok(undefined);
    }
    const written = await guarded(tx, async (savepoint) => {
      if (removed.length > 0) {
        await savepoint
          .delete(controllerPlants)
          .where(
            and(
              eq(controllerPlants.tenantId, actor.tenantId),
              eq(controllerPlants.controllerId, controller.id),
              inArray(controllerPlants.plantId, removed),
            ),
          );
      }
      if (added.length > 0) {
        await savepoint.insert(controllerPlants).values(
          added.map((plantId) => ({
            tenantId: actor.tenantId,
            controllerId: controller.id,
            plantId,
            controlCabinetId: controller.controlCabinetId,
          })),
        );
      }
    });
    if (!written.ok) {
      return written;
    }
    // Neue SPS behalten die Startversion. Jede spätere Änderung der Zuordnungen
    // zählt wie eine Änderung der Kopfdaten, auch im B5-Abgleich (FA-708).
    let version = controller.version;
    if (mode === "update") {
      const [row] = await tx
        .update(spsControllers)
        .set({ version: sql`${spsControllers.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(
            eq(spsControllers.tenantId, actor.tenantId),
            eq(spsControllers.id, controller.id),
            eq(spsControllers.version, controller.version),
          ),
        )
        .returning({ version: spsControllers.version });
      if (!row) {
        return err({ code: "VERSION_CONFLICT" });
      }
      version = row.version;
    }
    await recordChange(tx, {
      ...actor,
      visibility: cabinetVisibility(controller.controlCabinetId),
      entity: "sps_controller",
      entityId: controller.id,
      operation: "update",
      version,
      oldValues: { plantIds: [...before].sort() },
      newValues: { plantIds: [...after].sort() },
    });
    return ok(undefined);
  }
}

/** MS/TP-Geräte unter einem Controller, 2. Buchstabe B–Z (FA-209). */
export class MstpRepository {
  async listByControllers(
    tx: TenantTx,
    controllerIds: ReadonlyArray<string>,
    tenantId: string,
  ): Promise<ReadonlyArray<MstpRow>> {
    if (controllerIds.length === 0) {
      return [];
    }
    return tx
      .select()
      .from(mstpDevices)
      .where(
        and(
          eq(mstpDevices.tenantId, tenantId),
          inArray(mstpDevices.controllerId, [...controllerIds]),
        ),
      )
      .orderBy(asc(mstpDevices.letter), asc(mstpDevices.deviceTypeLetter));
  }

  async find(tx: TenantTx, id: string): Promise<MstpRow | undefined> {
    const [row] = await tx.select().from(mstpDevices).where(eq(mstpDevices.id, id));
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: {
      readonly controllerId: string;
      readonly letter: string;
      readonly deviceTypeLetter?: string;
      readonly name: string;
    },
  ): Promise<Result<MstpRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(mstpDevices)
        .values({ tenantId: actor.tenantId, ...values })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [row] = inserted.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, row.controllerId),
      entity: "mstp_device",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: { letter: row.letter, deviceTypeLetter: row.deviceTypeLetter, name: row.name },
    });
    return ok(row);
  }

  async rename(
    tx: TenantTx,
    actor: Actor,
    before: MstpRow,
    expectedVersion: number,
    name: string,
  ): Promise<Result<MstpRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const [row] = await tx
      .update(mstpDevices)
      .set({ name, version: sql`${mstpDevices.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(mstpDevices.id, before.id), eq(mstpDevices.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, row.controllerId),
      entity: "mstp_device",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { name: before.name },
      newValues: { name: row.name },
    });
    return ok(row);
  }
}
