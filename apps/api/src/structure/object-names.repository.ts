import type { NameChange, NamingScheme } from "@infralink/domain";
import { FZAG_NAMING_SCHEME, NAME_SEGMENTS, renameObjectName } from "@infralink/domain";
import { and, eq } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import {
  bacnetObjects,
  controlCabinets,
  fieldDevices,
  spsControllers,
  tenants,
} from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

/** Gültiges Namensschema des Mandanten, sonst das der FZAG (FA-101). */
function schemeOf(value: unknown): NamingScheme {
  if (
    typeof value === "object" &&
    value !== null &&
    "separator" in value &&
    typeof value.separator === "string" &&
    value.separator !== "" &&
    "segments" in value &&
    Array.isArray(value.segments)
  ) {
    const segments = value.segments.flatMap((segment: unknown) =>
      NAME_SEGMENTS.some((known) => known === segment)
        ? NAME_SEGMENTS.filter((known) => known === segment)
        : [],
    );
    if (segments.length === value.segments.length && segments.length > 0) {
      return { separator: value.separator, segments };
    }
  }
  return FZAG_NAMING_SCHEME;
}

/**
 * Benennt gespeicherte Object Names um, wenn sich ein Baustein ändert (FA-201, FA-204). BACnet-Objekte sind
 * materialisiert (AGENTS.md); die Umbenennung ist eine Massenänderung mit einem Ereignis und Geltungsbereich.
 */
export class ObjectNameRepository {
  async namingScheme(tx: TenantTx, tenantId: string): Promise<NamingScheme> {
    const [row] = await tx
      .select({ scheme: tenants.namingScheme })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return schemeOf(row?.scheme);
  }

  /** Objekte unter Schaltschränken mit diesem IWS-Code. */
  async renameForIws(
    tx: TenantTx,
    actor: Actor,
    iwsCodeId: string,
    change: NameChange,
  ): Promise<number> {
    const objects = await tx
      .select({ id: bacnetObjects.id, name: bacnetObjects.objectName })
      .from(bacnetObjects)
      .innerJoin(spsControllers, eq(spsControllers.id, bacnetObjects.controllerId))
      .innerJoin(controlCabinets, eq(controlCabinets.id, spsControllers.controlCabinetId))
      .where(eq(controlCabinets.iwsCodeId, iwsCodeId));
    return this.apply(tx, actor, objects, change, { iwsCodeId });
  }

  /** Objekte unter den Controllern eines Schaltschranks, wenn sein IWS-Code wechselt. */
  async renameForCabinet(
    tx: TenantTx,
    actor: Actor,
    cabinetId: string,
    change: NameChange,
  ): Promise<number> {
    const objects = await tx
      .select({ id: bacnetObjects.id, name: bacnetObjects.objectName })
      .from(bacnetObjects)
      .innerJoin(spsControllers, eq(spsControllers.id, bacnetObjects.controllerId))
      .where(eq(spsControllers.controlCabinetId, cabinetId));
    return this.apply(tx, actor, objects, change, { controlCabinetId: cabinetId });
  }

  /** Objekte der Feldgeräte einer Anlage. */
  async renameForPlant(
    tx: TenantTx,
    actor: Actor,
    plantId: string,
    change: NameChange,
  ): Promise<number> {
    const objects = await tx
      .select({ id: bacnetObjects.id, name: bacnetObjects.objectName })
      .from(bacnetObjects)
      .innerJoin(fieldDevices, eq(fieldDevices.id, bacnetObjects.fieldDeviceId))
      .where(eq(fieldDevices.plantId, plantId));
    return this.apply(tx, actor, objects, change, { plantId });
  }

  private async apply(
    tx: TenantTx,
    actor: Actor,
    objects: ReadonlyArray<{ readonly id: string; readonly name: string }>,
    change: NameChange,
    scope: Readonly<Record<string, string>>,
  ): Promise<number> {
    if (objects.length === 0) {
      return 0;
    }
    const scheme = await this.namingScheme(tx, actor.tenantId);
    let renamed = 0;
    for (const object of objects) {
      const next = renameObjectName(object.name, change, scheme);
      if (next.ok && next.value !== object.name) {
        await tx
          .update(bacnetObjects)
          .set({ objectName: next.value })
          .where(and(eq(bacnetObjects.id, object.id), eq(bacnetObjects.objectName, object.name)));
        renamed += 1;
      }
    }
    if (renamed > 0) {
      await recordChange(tx, {
        ...actor,
        entity: "bacnet_object",
        operation: "bulk-update",
        scope: { ...scope, renamed: String(renamed) },
        oldValues: undefined,
        newValues: { objectNames: "renamed" },
      });
    }
    return renamed;
  }
}
