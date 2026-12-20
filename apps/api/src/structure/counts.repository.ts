import { count, countDistinct, eq, inArray } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import { bacnetObjects, fieldDevices, spsControllers } from "../db/schema/index.ts";

export type Counts = { readonly fieldDevices: number; readonly objects: number };

const ZERO: Counts = { fieldDevices: 0, objects: 0 };

/** Anzahl Feldgeräte und BACnet-Objekte für den Explorer (FA-551). */
export class CountsRepository {
  async perCabinet(
    tx: TenantTx,
    cabinetIds: ReadonlyArray<string>,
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
      .where(inArray(spsControllers.controlCabinetId, [...cabinetIds]))
      .groupBy(spsControllers.controlCabinetId);
    return new Map(
      rows.map((row) => [row.key, { fieldDevices: row.fieldDevices, objects: row.objects }]),
    );
  }

  async perAssignment(
    tx: TenantTx,
    controllerIds: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, Counts>>> {
    const result = new Map<string, Map<string, Counts>>();
    if (controllerIds.length === 0) {
      return result;
    }
    const rows = await tx
      .select({
        controllerId: fieldDevices.controllerId,
        plantId: fieldDevices.plantId,
        fieldDevices: countDistinct(fieldDevices.id),
        objects: count(bacnetObjects.id),
      })
      .from(fieldDevices)
      .leftJoin(bacnetObjects, eq(bacnetObjects.fieldDeviceId, fieldDevices.id))
      .where(inArray(fieldDevices.controllerId, [...controllerIds]))
      .groupBy(fieldDevices.controllerId, fieldDevices.plantId);
    for (const row of rows) {
      const plants = result.get(row.controllerId) ?? new Map<string, Counts>();
      plants.set(row.plantId, { fieldDevices: row.fieldDevices, objects: row.objects });
      result.set(row.controllerId, plants);
    }
    return result;
  }

  async perPlant(
    tx: TenantTx,
    plantIds: ReadonlyArray<string>,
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
      .where(inArray(fieldDevices.plantId, [...plantIds]))
      .groupBy(fieldDevices.plantId);
    return new Map(
      rows.map((row) => [row.key, { fieldDevices: row.fieldDevices, objects: row.objects }]),
    );
  }
}

export function countsOf(map: ReadonlyMap<string, Counts>, key: string): Counts {
  return map.get(key) ?? ZERO;
}
