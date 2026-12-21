import type { Visibility } from "@infralink/domain";
import { cabinetVisibility, visibilityOfPlant } from "../db/visibility.ts";
import type { NameChange, NamingScheme } from "@infralink/domain";
import { FZAG_NAMING_SCHEME, NAME_SEGMENTS, renameObjectName } from "@infralink/domain";
import type { Result } from "@infralink/domain";
import { ok } from "@infralink/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { recordChange, recordObjectAudit } from "../db/change-log.ts";
import { changeStamp } from "../db/change-stamp.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import type { TenantTx } from "../db/database.ts";
import {
  bacnetObjects,
  controlCabinets,
  fieldDevices,
  spsControllers,
  tenants,
} from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

/** Umbenannte Objekte; Namen, die nicht zum Schema passen, bleiben und werden gemeldet (PR-02). */
export type RenameOutcome = { readonly renamed: number; readonly skipped: ReadonlyArray<string> };

const CHUNK = 500;

function chunks<T>(values: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>> {
  const result: Array<ReadonlyArray<T>> = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    result.push(values.slice(start, start + CHUNK));
  }
  return result;
}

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
  ): Promise<Result<RenameOutcome, WriteError>> {
    const objects = await tx
      .select({
        id: bacnetObjects.id,
        name: bacnetObjects.objectName,
        fieldDeviceId: bacnetObjects.fieldDeviceId,
      })
      .from(bacnetObjects)
      .innerJoin(spsControllers, eq(spsControllers.id, bacnetObjects.controllerId))
      .innerJoin(controlCabinets, eq(controlCabinets.id, spsControllers.controlCabinetId))
      .where(
        and(eq(bacnetObjects.tenantId, actor.tenantId), eq(controlCabinets.iwsCodeId, iwsCodeId)),
      );
    // Ein IWS-Code kann in mehreren Gebäudegruppen vorkommen: alle im Mandanten laden neu.
    return this.apply(tx, actor, objects, change, { iwsCodeId }, { kind: "tenant" });
  }

  /** Objekte unter den Controllern eines Schaltschranks, wenn sein IWS-Code wechselt. */
  async renameForCabinet(
    tx: TenantTx,
    actor: Actor,
    cabinetId: string,
    change: NameChange,
  ): Promise<Result<RenameOutcome, WriteError>> {
    const objects = await tx
      .select({
        id: bacnetObjects.id,
        name: bacnetObjects.objectName,
        fieldDeviceId: bacnetObjects.fieldDeviceId,
      })
      .from(bacnetObjects)
      .innerJoin(spsControllers, eq(spsControllers.id, bacnetObjects.controllerId))
      .where(
        and(
          eq(bacnetObjects.tenantId, actor.tenantId),
          eq(spsControllers.controlCabinetId, cabinetId),
        ),
      );
    return this.apply(
      tx,
      actor,
      objects,
      change,
      { controlCabinetId: cabinetId },
      cabinetVisibility(cabinetId),
    );
  }

  /** Objekte der Feldgeräte einer Anlage. */
  async renameForPlant(
    tx: TenantTx,
    actor: Actor,
    plantId: string,
    change: NameChange,
  ): Promise<Result<RenameOutcome, WriteError>> {
    const objects = await tx
      .select({
        id: bacnetObjects.id,
        name: bacnetObjects.objectName,
        fieldDeviceId: bacnetObjects.fieldDeviceId,
      })
      .from(bacnetObjects)
      .innerJoin(fieldDevices, eq(fieldDevices.id, bacnetObjects.fieldDeviceId))
      .where(and(eq(bacnetObjects.tenantId, actor.tenantId), eq(fieldDevices.plantId, plantId)));
    return this.apply(
      tx,
      actor,
      objects,
      change,
      { plantId },
      await visibilityOfPlant(tx, plantId),
    );
  }

  private async apply(
    tx: TenantTx,
    actor: Actor,
    objects: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly fieldDeviceId: string;
    }>,
    change: NameChange,
    scope: Readonly<Record<string, string>>,
    visibility: Visibility,
  ): Promise<Result<RenameOutcome, WriteError>> {
    if (objects.length === 0) {
      return ok({ renamed: 0, skipped: [] });
    }
    const scheme = await this.namingScheme(tx, actor.tenantId);
    const renames: Array<{ readonly id: string; readonly from: string; readonly to: string }> = [];
    const devices = new Set<string>();
    const skipped: Array<string> = [];
    for (const object of objects) {
      const next = renameObjectName(object.name, change, scheme);
      if (!next.ok) {
        skipped.push(object.name);
      } else if (next.value !== object.name) {
        renames.push({ id: object.id, from: object.name, to: next.value });
        devices.add(object.fieldDeviceId);
      }
    }
    const stamp = changeStamp(actor.actorId);
    for (const chunk of chunks(renames)) {
      // Ein UPDATE pro Block statt pro Objekt; die Version steigt, damit offene Entwürfe den Konflikt sehen (FA-708).
      const values = sql.join(
        chunk.map((entry) => sql`(${entry.id}::uuid, ${entry.to})`),
        sql`, `,
      );
      const written = await guarded(tx, (savepoint) =>
        savepoint.execute(sql`
          update bacnet_object as target
             set object_name = renamed.name, version = target.version + 1, updated_at = now(),
                 changed_at = ${stamp.changedAt}, changed_by_code = ${stamp.changedByCode}
            from (values ${values}) as renamed(id, name)
           where target.id = renamed.id and target.tenant_id = ${actor.tenantId}::uuid`),
      );
      if (!written.ok) {
        return written;
      }
    }
    // FA-708: Die Bearbeitung sendet die Geräteversion. Je Gerät genau ein
    // Versionsschritt, auch wenn sich mehrere seiner Objektnamen ändern.
    for (const ids of chunks([...devices])) {
      await tx
        .update(fieldDevices)
        .set({ version: sql`${fieldDevices.version}+1`, updatedAt: sql`now()` })
        .where(and(eq(fieldDevices.tenantId, actor.tenantId), inArray(fieldDevices.id, [...ids])));
    }
    if (renames.length > 0) {
      await recordChange(tx, {
        ...actor,
        visibility,
        entity: "bacnet_object",
        operation: "bulk-update",
        scope: { ...scope, renamed: String(renames.length) },
        oldValues: undefined,
        newValues: { objectNames: "renamed" },
      });
      // Alte und neue Namen pro Objekt im Audit-Log (FA-204, FA-704).
      await recordObjectAudit(
        tx,
        actor,
        renames.map((entry) => ({
          objectId: entry.id,
          operation: "update",
          oldValues: { objectName: entry.from },
          newValues: { objectName: entry.to },
        })),
      );
    }
    return ok({ renamed: renames.length, skipped });
  }
}
