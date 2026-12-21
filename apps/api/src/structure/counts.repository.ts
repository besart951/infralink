import { and, count, countDistinct, eq, inArray } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import { bacnetObjects, fieldDevices, spsControllers } from "../db/schema/index.ts";

export type Counts = { readonly fieldDevices: number; readonly objects: number };

const ZERO: Counts = { fieldDevices: 0, objects: 0 };

/** Anzahl Feldgeräte und BACnet-Objekte für den Explorer (FA-551). */
export class CountsRepository {
  async perCabinet(
    tx: TenantTx,
    cabinetIds: ReadonlyArray<string>,
    tenantId: string,
  ): Promise<ReadonlyMap<string, Counts>> {
    if (cabinetIds.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select({
        key: spsControllers.controlCabinetId,
        fieldDevices: countDistinct(fieldDevices.id),
        objects: count(bacnetObjects.id),
      })
      .from(fieldDevices)
      .innerJoin(spsControllers, eq(spsControllers.id, fieldDevices.controllerId))
      .leftJoin(bacnetObjects, eq(bacnetObjects.fieldDeviceId, fieldDevices.id))
      .where(
        and(
          eq(fieldDevices.tenantId, tenantId),
          inArray(spsControllers.controlCabinetId, [...cabinetIds]),
        ),
      )
      .groupBy(spsControllers.controlCabinetId);
    return new Map(
      rows.map((row) => [row.key, { fieldDevices: row.fieldDevices, objects: row.objects }]),
    );
  }

  async perAssignment(tx: TenantTx, controllerIds: ReadonlyArray<string>, tenantId: string) {
    // Eine Gruppierung für alle SPS, Anlagen und MS/TP-Blätter des Schranks.
    const result = {
      byController: new Map<string, Map<string, Counts & { direct: Counts }>>(),
      byBus: new Map<string, Counts>(),
    };
    if (controllerIds.length === 0) {
      return result;
    }
    const rows = await tx
      .select({
        controllerId: fieldDevices.controllerId,
        plantId: fieldDevices.plantId,
        mstpDeviceId: fieldDevices.mstpDeviceId,
        fieldDevices: countDistinct(fieldDevices.id),
        objects: count(bacnetObjects.id),
      })
      .from(fieldDevices)
      .leftJoin(bacnetObjects, eq(bacnetObjects.fieldDeviceId, fieldDevices.id))
      .where(
        and(
          eq(fieldDevices.tenantId, tenantId),
          inArray(fieldDevices.controllerId, [...controllerIds]),
        ),
      )
      .groupBy(fieldDevices.controllerId, fieldDevices.plantId, fieldDevices.mstpDeviceId);
    for (const row of rows) {
      const plants =
        result.byController.get(row.controllerId) ?? new Map<string, Counts & { direct: Counts }>();
      const before = plants.get(row.plantId);
      const counts = { fieldDevices: row.fieldDevices, objects: row.objects };
      plants.set(row.plantId, {
        ...add(before ?? ZERO, counts),
        direct: row.mstpDeviceId === null ? counts : (before?.direct ?? ZERO),
      });
      result.byController.set(row.controllerId, plants);
      if (row.mstpDeviceId !== null) {
        result.byBus.set(row.mstpDeviceId, add(countsOf(result.byBus, row.mstpDeviceId), counts));
      }
    }
    return result;
  }

  async perPlant(
    tx: TenantTx,
    plantIds: ReadonlyArray<string>,
    tenantId: string,
  ): Promise<ReadonlyMap<string, Counts>> {
    if (plantIds.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select({
        key: fieldDevices.plantId,
        fieldDevices: countDistinct(fieldDevices.id),
        objects: count(bacnetObjects.id),
      })
      .from(fieldDevices)
      .leftJoin(bacnetObjects, eq(bacnetObjects.fieldDeviceId, fieldDevices.id))
      .where(and(eq(fieldDevices.tenantId, tenantId), inArray(fieldDevices.plantId, [...plantIds])))
      .groupBy(fieldDevices.plantId);
    return new Map(
      rows.map((row) => [row.key, { fieldDevices: row.fieldDevices, objects: row.objects }]),
    );
  }
}

function add(a: Counts, b: Counts): Counts {
  return { fieldDevices: a.fieldDevices + b.fieldDevices, objects: a.objects + b.objects };
}

export function countsOf(map: ReadonlyMap<string, Counts>, key: string): Counts {
  return map.get(key) ?? ZERO;
}
