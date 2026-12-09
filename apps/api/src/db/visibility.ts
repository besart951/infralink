import type { Visibility } from "@infralink/domain";
import { eq } from "drizzle-orm";
import type { TenantTx } from "./database.ts";
import { fieldDevices, plants, spsControllers } from "./schema/index.ts";

/**
 * Sichtbarkeit von Live-Ereignissen (ADR 0004): alles unter einem Schaltschrank sieht, wer den Schaltschrank
 * sieht. Die Helfer lösen die ID des Schaltschranks auf, bevor das Ereignis geschrieben wird.
 */
export function cabinetVisibility(cabinetId: string): Visibility {
  return { kind: "cabinet", id: cabinetId };
}

export function buildingGroupVisibility(buildingGroupId: string): Visibility {
  return { kind: "building-group", id: buildingGroupId };
}

export function projectVisibility(projectId: string): Visibility {
  return { kind: "project", id: projectId };
}

/** Unbekanntes Ziel: nur Admins, damit nie zu viele ein Ereignis erhalten. */
const ADMINS: Visibility = { kind: "admins" };

export async function visibilityOfPlant(tx: TenantTx, plantId: string): Promise<Visibility> {
  const [row] = await tx
    .select({ cabinetId: plants.controlCabinetId })
    .from(plants)
    .where(eq(plants.id, plantId));
  return row === undefined ? ADMINS : cabinetVisibility(row.cabinetId);
}

export async function visibilityOfController(
  tx: TenantTx,
  controllerId: string,
): Promise<Visibility> {
  const [row] = await tx
    .select({ cabinetId: spsControllers.controlCabinetId })
    .from(spsControllers)
    .where(eq(spsControllers.id, controllerId));
  return row === undefined ? ADMINS : cabinetVisibility(row.cabinetId);
}

export async function visibilityOfFieldDevice(
  tx: TenantTx,
  fieldDeviceId: string,
): Promise<Visibility> {
  const [row] = await tx
    .select({ controllerId: fieldDevices.controllerId })
    .from(fieldDevices)
    .where(eq(fieldDevices.id, fieldDeviceId));
  return row === undefined ? ADMINS : visibilityOfController(tx, row.controllerId);
}
