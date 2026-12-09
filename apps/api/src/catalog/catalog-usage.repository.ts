import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import {
  b4Combinations,
  b4Requests,
  buildingGroups,
  controlCabinets,
  fieldDevices,
  objectDataTemplates,
  plants,
  spsControllers,
} from "../db/schema/index.ts";
import type { Actor } from "../structure/actor.ts";

export type DeviceUse = {
  readonly fieldDeviceId: string;
  readonly controllerId: string;
  readonly cabinetId: string;
  readonly groupNumber: number;
  readonly plantCode: number;
  readonly controllerLetter: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
  readonly catalogVersionId: string;
  readonly templatePattern: string;
  readonly templateVersion: number;
};

/** Warum ein Gerät ersetzt werden muss: Kombination läuft aus (FA-404) oder Vorlage ist nicht mehr im Katalog. */
export type ReplacementReason = "retiring" | "template-removed";

/** Sichtbare Schaltschränke; `undefined` = alle des Mandanten (Bauherr ohne Projektfilter). */
export type CabinetScope = ReadonlyArray<string> | undefined;

function inScope(scope: CabinetScope) {
  // Leere Liste: nichts sichtbar; `in ()` ist kein gültiges SQL.
  return scope === undefined
    ? undefined
    : inArray(controlCabinets.id, scope.length === 0 ? [NO_ID] : [...scope]);
}

const NO_ID = "00000000-0000-0000-0000-000000000000";

export type B4RequestRow = typeof b4Requests.$inferSelect;

/**
 * Welche Feldgeräte einen Katalogeintrag verwenden: veraltete Vorlagenversion (FA-405, PR-19) und auslaufende
 * B4-Kombination (FA-404, PR-07). Gelesen wird über alle sichtbaren Schaltschränke, gefiltert im Service.
 */
export class CatalogUsageRepository {
  private devices(tx: TenantTx) {
    return tx
      .select({
        fieldDeviceId: fieldDevices.id,
        controllerId: fieldDevices.controllerId,
        cabinetId: spsControllers.controlCabinetId,
        groupNumber: buildingGroups.number,
        plantCode: plants.code,
        controllerLetter: spsControllers.letter,
        systemPart: fieldDevices.systemPart,
        apparatus: fieldDevices.apparatus,
        position: fieldDevices.position,
        catalogVersionId: fieldDevices.catalogVersionId,
        templatePattern: fieldDevices.templatePattern,
        templateVersion: fieldDevices.templateVersion,
      })
      .from(fieldDevices)
      .innerJoin(plants, eq(plants.id, fieldDevices.plantId))
      .innerJoin(spsControllers, eq(spsControllers.id, fieldDevices.controllerId))
      .innerJoin(controlCabinets, eq(controlCabinets.id, spsControllers.controlCabinetId))
      .innerJoin(buildingGroups, eq(buildingGroups.id, controlCabinets.buildingGroupId));
  }

  /** Geräte, deren Vorlagenversion kleiner ist als die der angegebenen Katalogversion. */
  async outdated(
    tx: TenantTx,
    latestVersionId: string,
    scope: CabinetScope,
  ): Promise<ReadonlyArray<DeviceUse & { readonly latestVersion: number }>> {
    const rows = await this.devices(tx)
      .innerJoin(
        objectDataTemplates,
        and(
          eq(objectDataTemplates.catalogVersionId, latestVersionId),
          eq(objectDataTemplates.pattern, fieldDevices.templatePattern),
        ),
      )
      .where(
        and(
          sql`${fieldDevices.templateVersion} < ${objectDataTemplates.templateVersion}`,
          inScope(scope),
        ),
      )
      .orderBy(asc(buildingGroups.number), asc(plants.code), asc(fieldDevices.position));
    const latest = await tx
      .select({
        pattern: objectDataTemplates.pattern,
        version: objectDataTemplates.templateVersion,
      })
      .from(objectDataTemplates)
      .where(
        and(
          eq(objectDataTemplates.catalogVersionId, latestVersionId),
          inArray(
            objectDataTemplates.pattern,
            rows.length === 0 ? [""] : [...new Set(rows.map((row) => row.templatePattern))],
          ),
        ),
      );
    const versions = new Map(latest.map((row) => [row.pattern, row.version]));
    return rows.map((row) => ({
      ...row,
      latestVersion: versions.get(row.templatePattern) ?? row.templateVersion,
    }));
  }

  /** Geräte, deren Kombination in der Katalogversion auslaufend ist (Liste «Ersatz nötig»). */
  async needingReplacement(
    tx: TenantTx,
    versionId: string,
    scope: CabinetScope,
  ): Promise<ReadonlyArray<DeviceUse & { readonly reason: ReplacementReason }>> {
    // Räume und Zonen führt B4 stellvertretend als R01 bzw. Z01 (canonicalSystemPart).
    const canonical = sql`case when ${fieldDevices.systemPart} ~ '^[RZ][0-9]{2}$' then substr(${fieldDevices.systemPart}, 1, 1) || '01' else ${fieldDevices.systemPart} end`;
    const retiring = await this.devices(tx)
      .innerJoin(
        b4Combinations,
        and(
          eq(b4Combinations.catalogVersionId, versionId),
          eq(b4Combinations.status, "retiring"),
          eq(b4Combinations.apparatus, fieldDevices.apparatus),
          sql`${b4Combinations.systemPart} = ${canonical}`,
          sql`${plants.code} between ${b4Combinations.fromCode} and ${b4Combinations.toCode}`,
        ),
      )
      .where(inScope(scope))
      .orderBy(asc(buildingGroups.number), asc(plants.code), asc(fieldDevices.position));
    // Vorlage in der neuesten Version entfernt: das Gerät lässt sich nicht mehr aktualisieren.
    const removed = await this.devices(tx)
      .leftJoin(
        objectDataTemplates,
        and(
          eq(objectDataTemplates.catalogVersionId, versionId),
          eq(objectDataTemplates.pattern, fieldDevices.templatePattern),
        ),
      )
      .where(and(isNull(objectDataTemplates.id), inScope(scope)))
      .orderBy(asc(buildingGroups.number), asc(plants.code), asc(fieldDevices.position));
    const seen = new Set(retiring.map((row) => row.fieldDeviceId));
    return [
      ...retiring.map((row) => ({ ...row, reason: "retiring" as const })),
      ...removed
        .filter((row) => !seen.has(row.fieldDeviceId))
        .map((row) => ({ ...row, reason: "template-removed" as const })),
    ];
  }

  async template(tx: TenantTx, versionId: string, pattern: string) {
    const [row] = await tx
      .select()
      .from(objectDataTemplates)
      .where(
        and(
          eq(objectDataTemplates.catalogVersionId, versionId),
          eq(objectDataTemplates.pattern, pattern),
        ),
      );
    return row;
  }
}

/** B4-Anträge (FA-406, FA-407). */
export class B4RequestRepository {
  async list(tx: TenantTx): Promise<ReadonlyArray<B4RequestRow>> {
    return tx.select().from(b4Requests).orderBy(asc(b4Requests.status), desc(b4Requests.createdAt));
  }

  async find(tx: TenantTx, id: string): Promise<B4RequestRow | undefined> {
    const [row] = await tx.select().from(b4Requests).where(eq(b4Requests.id, id));
    return row;
  }

  /** Offener Antrag für dieselbe Kombination in derselben Anlageart (keine Doppelanträge). */
  async openFor(
    tx: TenantTx,
    values: { readonly plantCode: number; readonly systemPart: string; readonly apparatus: string },
  ): Promise<B4RequestRow | undefined> {
    const [row] = await tx
      .select()
      .from(b4Requests)
      .where(
        and(
          eq(b4Requests.status, "open"),
          eq(b4Requests.plantCode, values.plantCode),
          eq(b4Requests.systemPart, values.systemPart),
          eq(b4Requests.apparatus, values.apparatus),
        ),
      )
      .limit(1);
    return row;
  }

  /** Schaltschrank des Feldgeräts, auf das sich ein Antrag bezieht (RLS grenzt auf den Mandanten ein). */
  async cabinetOfDevice(tx: TenantTx, fieldDeviceId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ cabinetId: spsControllers.controlCabinetId })
      .from(fieldDevices)
      .innerJoin(spsControllers, eq(spsControllers.id, fieldDevices.controllerId))
      .where(eq(fieldDevices.id, fieldDeviceId));
    return row?.cabinetId;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: {
      readonly plantCode: number;
      readonly systemPart: string;
      readonly apparatus: string;
      readonly reason: string;
      readonly fieldDeviceId: string | null;
    },
  ): Promise<Result<B4RequestRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(b4Requests)
        .values({ tenantId: actor.tenantId, requestedBy: actor.actorId ?? null, ...values })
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
      visibility: { kind: "tenant" },
      ...actor,
      entity: "b4_request",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: {
        plantCode: row.plantCode,
        combination: `${row.systemPart}${row.apparatus}`,
        reason: row.reason,
      },
    });
    return ok(row);
  }

  async decide(
    tx: TenantTx,
    actor: Actor,
    before: B4RequestRow,
    expectedVersion: number,
    decision: {
      readonly status: "approved" | "rejected";
      readonly note: string | null;
      readonly catalogVersionId: string | null;
    },
  ): Promise<Result<B4RequestRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const [row] = await tx
      .update(b4Requests)
      .set({
        status: decision.status,
        decisionNote: decision.note,
        catalogVersionId: decision.catalogVersionId,
        decidedBy: actor.actorId ?? null,
        decidedAt: sql`now()`,
        version: sql`${b4Requests.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(b4Requests.id, before.id),
          eq(b4Requests.version, expectedVersion),
          eq(b4Requests.status, "open"),
        ),
      )
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "b4_request",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { status: before.status },
      newValues: { status: row.status, note: row.decisionNote },
    });
    return ok(row);
  }
}
