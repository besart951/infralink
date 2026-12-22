import { b5ObjectSuffix } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import { b5References, bacnetObjects, fieldDevices, spsControllers } from "../db/schema/index.ts";

type ExistingObject = typeof bacnetObjects.$inferSelect;

/** Feldgerät in InfraLink mit seinen Objekten, für den Abgleich mit der Datei (ADR 0007). */
export type ExistingDevice = {
  readonly id: string;
  readonly controllerId: string;
  readonly mstpDeviceId: string | null;
  readonly version: number;
  /** Name wie in der Datei: Objektname ohne Typ und Adresse. */
  readonly name: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly systemPartText: string | null;
  readonly apparatusText: string | null;
  readonly textIndividual: string | null;
  readonly bmk: string | null;
  readonly objects: ReadonlyArray<ExistingObject>;
};

/** Herkunft und Bestandsabgleich für den B5-Import. */
export class B5ImportRepository {
  async saveReference(tx: TenantTx, values: typeof b5References.$inferInsert) {
    await tx
      .insert(b5References)
      .values(values)
      .onConflictDoNothing({
        target: [b5References.tenantId, b5References.controllerId, b5References.gaDevice],
      });
  }
  /** PR-01 · Ein Vergleich der Zielnamen für den ganzen Mandanten. IDs bleiben intern. */
  async objectOwners(
    tx: TenantTx,
    tenantId: string,
    targets: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, string>> {
    if (targets.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select({ name: bacnetObjects.objectName, id: bacnetObjects.fieldDeviceId })
      .from(bacnetObjects)
      .where(
        and(
          eq(bacnetObjects.tenantId, tenantId),
          sql`${bacnetObjects.objectName} = any(${sql.param(targets)}::text[])`,
        ),
      );
    return new Map(rows.map((row) => [row.name, row.id]));
  }

  /** Feldgeräte aller Controller eines Schaltschranks, mit Objekten. */
  async devicesOfCabinet(
    tx: TenantTx,
    tenantId: string,
    cabinetId: string,
    separator: string,
  ): Promise<ReadonlyArray<ExistingDevice>> {
    const devices = await tx
      .select({
        id: fieldDevices.id,
        controllerId: fieldDevices.controllerId,
        mstpDeviceId: fieldDevices.mstpDeviceId,
        version: fieldDevices.version,
        systemPart: fieldDevices.systemPart,
        apparatus: fieldDevices.apparatus,
        systemPartText: fieldDevices.systemPartText,
        apparatusText: fieldDevices.apparatusText,
        textIndividual: fieldDevices.textIndividual,
        bmk: fieldDevices.bmk,
      })
      .from(fieldDevices)
      .innerJoin(spsControllers, eq(spsControllers.id, fieldDevices.controllerId))
      .where(
        and(
          eq(spsControllers.controlCabinetId, cabinetId),
          eq(spsControllers.tenantId, tenantId),
          eq(fieldDevices.tenantId, tenantId),
        ),
      );
    if (devices.length === 0) {
      return [];
    }
    const objects = await tx
      .select()
      .from(bacnetObjects)
      .where(
        and(
          eq(bacnetObjects.tenantId, tenantId),
          inArray(
            bacnetObjects.fieldDeviceId,
            devices.map((device) => device.id),
          ),
        ),
      )
      .orderBy(asc(bacnetObjects.objectName));
    const byDevice = new Map<string, Array<ExistingObject>>();
    for (const object of objects) {
      const list = byDevice.get(object.fieldDeviceId) ?? [];
      list.push(object);
      byDevice.set(object.fieldDeviceId, list);
    }
    return devices.flatMap((device) => {
      const own = byDevice.get(device.id) ?? [];
      const first = own[0];
      return first === undefined
        ? []
        : [
            {
              ...device,
              name: first.objectName.slice(0, b5ObjectSuffix(first.objectName, separator)?.start),
              objects: own,
            },
          ];
    });
  }
}
