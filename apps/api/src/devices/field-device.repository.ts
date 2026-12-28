import { randomUUID } from "node:crypto";
import { visibilityOfController } from "../db/visibility.ts";
import type {
  BacnetObject,
  BacnetObjectType,
  FieldDeviceSpecification,
  MaterializedObject,
  OverridableField,
  PlaceholderValues,
  Responsibility,
  Result,
} from "@infralink/domain";
import { err, objectAuditChanges, ok, snapshotObject, PLACEHOLDER } from "@infralink/domain";
import type { SQL } from "drizzle-orm";
import { and, asc, count, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { ObjectAudit } from "../db/change-log.ts";
import { recordAuditBatch, recordChange, recordObjectAudit } from "../db/change-log.ts";
import { changeStamp } from "../db/change-stamp.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import {
  bacnetObjects,
  fieldDevices,
  plants,
  mstpDevices,
  spsControllers,
} from "../db/schema/index.ts";
import type { ControllerRow } from "../structure/controller.repository.ts";
import type { Actor } from "../structure/actor.ts";

type ControllerRef = Pick<ControllerRow, "id" | "tenantId">;
export type FieldDeviceRow = typeof fieldDevices.$inferSelect & {
  readonly unverifiedRoomNumber?: string | null;
};

/** FA-210 #241: Der Rohwert ist nur in der Vorschau sichtbar. PR-16, Duplikate und
 * normale Änderungen erhalten bis zur Bestätigung eine offene Nummer. */
function forEditing(device: FieldDeviceRow): FieldDeviceRow {
  return device.roomNumberConfirmed
    ? device
    : { ...device, unverifiedRoomNumber: device.roomNumber, roomNumber: null };
}

/** FA-704: Auch wenn nur der Prüfstatus wechselt, bleibt der gespeicherte Text nachvollziehbar. */
function roomAudit(row: Pick<FieldDeviceRow, "roomNumber" | "unverifiedRoomNumber">) {
  return {
    roomNumber: row.unverifiedRoomNumber ?? row.roomNumber,
    roomNumberConfirmed:
      row.unverifiedRoomNumber === null || row.unverifiedRoomNumber === undefined,
  };
}
export type BacnetObjectRow = typeof bacnetObjects.$inferSelect;

/** Geräteangaben, die beim Anlegen und Ändern gespeichert werden. */
export type FieldDeviceValues = {
  readonly controllerId: string;
  readonly mstpDeviceId: string | null;
  readonly plantId: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
  readonly roomNumber: string | null;
  readonly textIndividual: string | null;
  readonly bmk: string | null;
  readonly responsibility: Responsibility;
  readonly catalogVersionId: string;
  readonly templatePattern: string;
  readonly templateVersion: number;
  /** Projektvorlage statt Katalogvorlage (ADR 0006); `templateVersion` ist dann ihre Revision. */
  readonly projectTemplateId: string | null;
  readonly enabledOptionals: ReadonlyArray<string>;
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
  readonly specification: FieldDeviceSpecification;
  /** Bezeichnung aus einer importierten Datei (6.2); fehlt sie beim Ändern, bleibt die gespeicherte. */
  readonly systemPartText?: string | null;
  readonly apparatusText?: string | null;
};

/** Filter der Objektliste (FA-552). */
export type ObjectFilter = {
  readonly mstpDeviceId?: string | null;
  readonly type: BacnetObjectType | undefined;
  readonly plantId: string | undefined;
  readonly responsibility: Responsibility | undefined;
  readonly deviation: boolean | undefined;
  readonly fieldDeviceIds: ReadonlyArray<string> | undefined;
  readonly query: string | undefined;
};

// FA-209. null = SPS-Blatt, UUID = MS/TP-Blatt, ausgelassen = gesamter Controller.
function sheetFilter(mstpDeviceId: string | null | undefined): SQL | undefined {
  if (mstpDeviceId === undefined) {
    return undefined;
  }
  return mstpDeviceId === null
    ? isNull(fieldDevices.mstpDeviceId)
    : eq(fieldDevices.mstpDeviceId, mstpDeviceId);
}

function isDeviation() {
  return or(eq(bacnetObjects.origin, "custom"), sql`cardinality(${bacnetObjects.overrides}) > 0`);
}
function withPlaceholders(
  column: typeof bacnetObjects.alarmDefinition | typeof bacnetObjects.remark,
) {
  return sql<
    string | null
  >`string_agg(${column}, ' ') filter (where position(${PLACEHOLDER} in ${column}) > 0)`;
}

const CHUNK = 500;

function chunks<T>(values: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>> {
  const result: Array<ReadonlyArray<T>> = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    result.push(values.slice(start, start + CHUNK));
  }
  return result;
}

/** Revisionsfelder eines Objekts für Historie und Vergleich (FA-703, FA-704). */
function snapshotOf(id: string, object: BacnetObject) {
  return snapshotObject(id, "", object);
}

/** Geänderte Felder als Audit-Eintrag; ohne Änderung keiner. */
function updateAudit(
  id: string,
  before: BacnetObject,
  after: BacnetObject,
): ReadonlyArray<ObjectAudit> {
  const changes = objectAuditChanges(snapshotOf(id, before), snapshotOf(id, after));
  const oldState = JSON.stringify(before.stateSource ?? {});
  const newState = JSON.stringify(after.stateSource ?? {});
  if (changes.length === 0 && oldState === newState) {
    return [];
  }
  const oldValues: Record<string, string> = Object.fromEntries(
    changes.map((change) => [change.field, change.from]),
  );
  const newValues: Record<string, string> = Object.fromEntries(
    changes.map((change) => [change.field, change.to]),
  );
  if (oldState !== newState) {
    oldValues["stateSource"] = oldState;
    newValues["stateSource"] = newState;
  }
  return [{ objectId: id, operation: "update", oldValues, newValues }];
}

function createAudit(row: { readonly id: string; readonly objectName: string }): ObjectAudit {
  return {
    objectId: row.id,
    operation: "create",
    oldValues: undefined,
    newValues: { objectName: row.objectName },
  };
}

function key(object: { readonly type: string; readonly address: number }): string {
  return `${object.type}${object.address}`;
}

/** Spaltenwerte eines materialisierten Objekts. */
function columns(object: MaterializedObject) {
  return {
    type: object.type,
    address: object.address,
    objectName: object.objectName,
    description: object.description,
    stateSource: object.stateSource ?? null,
    designation: object.designation ?? null,
    textFix: object.textFix,
    textIndividual: object.textIndividual ?? null,
    stateText: object.stateText ?? null,
    notificationClass: object.notificationClass ?? null,
    alarmDefinition: object.alarmDefinition ?? null,
    refObject: object.refObject ?? null,
    hwDo: object.hwPoints.DO ?? 0,
    hwAo: object.hwPoints.AO ?? 0,
    hwDi: object.hwPoints.DI ?? 0,
    hwAi: object.hwPoints.AI ?? 0,
    gmsVisible: object.gmsVisible,
    bmk: object.bmk ?? null,
    unit: object.unit ?? null,
    remark: object.remark ?? null,
    size: object.size ?? null,
    instanceNumber: object.instanceNumber ?? null,
    responsibility: object.responsibility,
    origin: object.origin,
    overrides: [...object.overrides],
  };
}

function optional<T>(value: T | null): T | undefined {
  return value === null ? undefined : value;
}

export function hwPointsOf(row: Pick<BacnetObjectRow, "hwDo" | "hwAo" | "hwDi" | "hwAi">) {
  return { DO: row.hwDo, AO: row.hwAo, DI: row.hwDi, AI: row.hwAi };
}

/** Gespeicherte Zeile als Fachobjekt. */
export function toBacnetObject(row: BacnetObjectRow): BacnetObject {
  return {
    type: row.type,
    address: row.address,
    objectName: row.objectName,
    description: row.description,
    stateSource: optional(row.stateSource),
    designation: optional(row.designation),
    textFix: row.textFix,
    textIndividual: optional(row.textIndividual),
    stateText: optional(row.stateText),
    notificationClass: optional(row.notificationClass),
    alarmDefinition: optional(row.alarmDefinition),
    refObject: optional(row.refObject),
    hwPoints: hwPointsOf(row),
    gmsVisible: row.gmsVisible,
    bmk: optional(row.bmk),
    unit: optional(row.unit),
    remark: optional(row.remark),
    size: optional(row.size),
    instanceNumber: optional(row.instanceNumber),
    responsibility: row.responsibility,
    origin: row.origin,
  };
}

/** Felder der Massenbearbeitung (FA-514). */
export type BulkField =
  | { readonly field: "gmsVisible"; readonly value: boolean }
  | { readonly field: "responsibility"; readonly value: Responsibility }
  | { readonly field: "notificationClass"; readonly value: number | null }
  | { readonly field: "bmk" | "remark" | "unit" | "stateText"; readonly value: string | null };

function bulkSet(change: BulkField) {
  switch (change.field) {
    case "gmsVisible":
      return { gmsVisible: change.value };
    case "responsibility":
      return { responsibility: change.value };
    case "notificationClass":
      return { notificationClass: change.value };
    case "bmk":
      return { bmk: change.value };
    case "remark":
      return { remark: change.value };
    case "unit":
      return { unit: change.value };
    case "stateText":
      return { stateText: change.value };
    default:
      return change satisfies never;
  }
}

/** Spalte der Sammeländerung; nur Zeilen mit anderem Wert erhalten einen neuen Änderungsstempel (FA-106). */
function bulkColumn(change: BulkField) {
  switch (change.field) {
    case "gmsVisible":
      return bacnetObjects.gmsVisible;
    case "responsibility":
      return bacnetObjects.responsibility;
    case "notificationClass":
      return bacnetObjects.notificationClass;
    case "bmk":
      return bacnetObjects.bmk;
    case "remark":
      return bacnetObjects.remark;
    case "unit":
      return bacnetObjects.unit;
    case "stateText":
      return bacnetObjects.stateText;
    default:
      return change satisfies never;
  }
}

function bulkStamp(change: BulkField, actorId: string | undefined) {
  const stamp = changeStamp(actorId);
  const differs = sql`${bulkColumn(change)} is distinct from ${change.value}`;
  return {
    changedAt: sql`case when ${differs} then ${stamp.changedAt} else ${bacnetObjects.changedAt} end`,
    changedByCode: sql`case when ${differs} then ${stamp.changedByCode} else ${bacnetObjects.changedByCode} end`,
  };
}

/** Letzte Änderung aus der Datei. */
/** AU und AV aus der Datei; ein leeres AV bleibt leer, statt das Kürzel der importierenden Person zu tragen (T-03). */
export type ImportedStamp = { readonly changedAt: Date; readonly changedBy: string | null };

export type ImportedStamps = {
  readonly device: ImportedStamp | undefined;
  readonly objects: ReadonlyMap<string, ImportedStamp>;
};

export type DeviceInsertion = {
  readonly values: FieldDeviceValues;
  readonly objects: ReadonlyArray<MaterializedObject>;
  readonly stamps?: ImportedStamps;
};

/** T-03 · Leere Excel-Stempel bleiben leer. Ansonsten stammen Zeit und Kürzel aus der Datei. */
function importedStamp(stamp: ImportedStamp | undefined) {
  return {
    changedAt: stamp?.changedAt ?? null,
    changedByCode: stamp?.changedBy?.slice(0, 32) ?? null,
  };
}
function creationDetails(entry: DeviceInsertion) {
  const { values, objects } = entry;
  return {
    controllerId: values.controllerId,
    template: values.templatePattern,
    position: values.position,
    objects: objects.length,
  };
}

/**
 * Feldgeräte und ihre materialisierten BACnet-Objekte (FA-501 bis FA-514). Objekte werden beim Speichern pro
 * Adresse abgeglichen: gleiche Adresse behält ihre ID (Live-Ereignisse und Konflikte, FA-707), neue kommen dazu,
 * fehlende fallen weg.
 */
export class FieldDeviceRepository {
  async listByController(
    tx: TenantTx,
    controller: ControllerRef,
    mstpDeviceId?: string | null,
  ): Promise<ReadonlyArray<FieldDeviceRow & { readonly plantCode: number }>> {
    return tx
      .select({ device: fieldDevices, plantCode: plants.code })
      .from(fieldDevices)
      .innerJoin(plants, eq(plants.id, fieldDevices.plantId))
      .where(
        and(
          eq(fieldDevices.tenantId, controller.tenantId),
          eq(fieldDevices.controllerId, controller.id),
          sheetFilter(mstpDeviceId),
        ),
      )
      .orderBy(
        asc(plants.code),
        asc(fieldDevices.systemPart),
        asc(fieldDevices.apparatus),
        asc(fieldDevices.position),
      )
      .then((rows) => rows.map((row) => ({ ...forEditing(row.device), plantCode: row.plantCode })));
  }

  /** FA-210 · Über alle SPS und Busblätter der Anlage. Beim Schreiben die gewählten Zeilen sperren. */
  async inRoom(
    tx: TenantTx,
    tenantId: string,
    plantId: string,
    code: string,
    selected?: ReadonlyArray<string>,
  ) {
    const query = tx
      .select({
        id: fieldDevices.id,
        version: fieldDevices.version,
        controllerId: fieldDevices.controllerId,
        systemPart: fieldDevices.systemPart,
        apparatus: fieldDevices.apparatus,
        position: fieldDevices.position,
        roomNumber: sql<
          string | null
        >`case when ${fieldDevices.roomNumberConfirmed} then ${fieldDevices.roomNumber} end`,
        unverifiedRoomNumber: sql<
          string | null
        >`case when not ${fieldDevices.roomNumberConfirmed} then ${fieldDevices.roomNumber} end`,
        mountingLocation: sql<string | null>`${fieldDevices.specification} ->> 'mountingLocation'`,
        textIndividual: fieldDevices.textIndividual,
        controllerLetter: spsControllers.letter,
        status: spsControllers.status,
        bus: mstpDevices.letter,
        deviceType: mstpDevices.deviceTypeLetter,
      })
      .from(fieldDevices)
      .innerJoin(
        spsControllers,
        and(
          eq(fieldDevices.controllerId, spsControllers.id),
          eq(spsControllers.tenantId, tenantId),
        ),
      )
      .leftJoin(
        mstpDevices,
        and(eq(fieldDevices.mstpDeviceId, mstpDevices.id), eq(mstpDevices.tenantId, tenantId)),
      )
      .where(
        and(
          eq(fieldDevices.tenantId, tenantId),
          eq(fieldDevices.plantId, plantId),
          eq(fieldDevices.systemPart, code),
          selected ? inArray(fieldDevices.id, [...selected]) : undefined,
        ),
      )
      .orderBy(
        asc(spsControllers.letter),
        asc(fieldDevices.apparatus),
        asc(fieldDevices.position),
        asc(fieldDevices.id),
      );
    return selected ? query.for("update", { of: fieldDevices }) : query;
  }

  /** Nur auf den gesperrten Zeilen der Auswahl. Objekte und Text-Individuell bleiben unverändert. */
  async setRoomNumber(
    tx: TenantTx,
    actor: Actor,
    selected: ReadonlyArray<
      Pick<FieldDeviceRow, "id" | "roomNumber" | "unverifiedRoomNumber" | "controllerId">
    >,
    number: string,
  ) {
    const changes = selected.filter((row) => row.roomNumber !== number);
    if (changes.length === 0) {
      return;
    }
    await tx
      .update(fieldDevices)
      .set({
        roomNumber: number,
        roomNumberConfirmed: true,
        version: sql`${fieldDevices.version} + 1`,
        updatedAt: sql`now()`,
        ...changeStamp(actor.actorId),
      })
      .where(
        and(
          eq(fieldDevices.tenantId, actor.tenantId),
          inArray(
            fieldDevices.id,
            changes.map((row) => row.id),
          ),
        ),
      );
    await recordAuditBatch(
      tx,
      actor,
      "field_device",
      changes.map((row) => ({
        entityId: row.id,
        operation: "update",
        oldValues: { controllerId: row.controllerId, ...roomAudit(row) },
        newValues: { controllerId: row.controllerId, ...roomAudit({ roomNumber: number }) },
      })),
    );
  }

  async find(tx: TenantTx, id: string): Promise<FieldDeviceRow | undefined> {
    const [row] = await tx.select().from(fieldDevices).where(eq(fieldDevices.id, id));
    return row && forEditing(row);
  }

  async findObject(tx: TenantTx, id: string): Promise<BacnetObjectRow | undefined> {
    const [row] = await tx.select().from(bacnetObjects).where(eq(bacnetObjects.id, id));
    return row;
  }

  async objects(tx: TenantTx, fieldDeviceId: string): Promise<ReadonlyArray<BacnetObjectRow>> {
    return tx
      .select()
      .from(bacnetObjects)
      .where(eq(bacnetObjects.fieldDeviceId, fieldDeviceId))
      .orderBy(asc(bacnetObjects.type), asc(bacnetObjects.address));
  }

  /** FA-553, PR-20 · Je Gerät und Typ einmal zählen. Für die Platzhalter nur Texte mit
   * Treffern laden. Ein Leerzeichen verhindert neue Platzhalter über zwei Textgrenzen hinweg. */
  async counterRows(tx: TenantTx, controller: ControllerRef, mstpDeviceId?: string | null) {
    const o = bacnetObjects;
    const filter = sheetFilter(mstpDeviceId);
    const devices =
      filter &&
      tx
        .select({ id: fieldDevices.id })
        .from(fieldDevices)
        .where(
          and(
            eq(fieldDevices.tenantId, controller.tenantId),
            eq(fieldDevices.controllerId, controller.id),
            filter,
          ),
        );
    return tx
      .select({
        fieldDeviceId: o.fieldDeviceId,
        type: o.type,
        objectCount: count(),
        hwDo: sql<number>`sum(${o.hwDo})`.mapWith(Number),
        hwAo: sql<number>`sum(${o.hwAo})`.mapWith(Number),
        hwDi: sql<number>`sum(${o.hwDi})`.mapWith(Number),
        hwAi: sql<number>`sum(${o.hwAi})`.mapWith(Number),
        deviating: sql<number>`count(*) filter (where ${isDeviation()})`.mapWith(Number),
        hardware:
          sql<number>`count(*) filter (where ${o.hwDo} > 0 or ${o.hwAo} > 0 or ${o.hwDi} > 0 or ${o.hwAi} > 0)`.mapWith(
            Number,
          ),
        alarmDefinition: withPlaceholders(o.alarmDefinition),
        remark: withPlaceholders(o.remark),
      })
      .from(o)
      .where(
        and(
          eq(o.tenantId, controller.tenantId),
          eq(o.controllerId, controller.id),
          devices && inArray(o.fieldDeviceId, devices),
        ),
      )
      .groupBy(o.fieldDeviceId, o.type);
  }

  /** FA-552, NFA-102. Die Treffer nur einmal in PostgreSQL bestimmen. PR-13 und PR-17
   * benötigen auch ausserhalb der Suche liegende Objekte derselben Geräte. */
  async objectsForChecks(
    tx: TenantTx,
    controller: ControllerRef,
    candidates?: ObjectFilter,
  ): Promise<{
    readonly objects: ReadonlyArray<BacnetObjectRow>;
    readonly matches: ReadonlySet<string> | undefined;
  }> {
    const criteria = candidates && this.criteria(candidates);
    if (!criteria) {
      return { objects: await this.objectsOfController(tx, controller), matches: undefined };
    }
    const o = bacnetObjects;
    const hits = tx.$with("hits").as(
      tx
        .select({ id: o.id, device: o.fieldDeviceId })
        .from(o)
        .innerJoin(
          fieldDevices,
          and(eq(fieldDevices.tenantId, controller.tenantId), eq(fieldDevices.id, o.fieldDeviceId)),
        )
        .where(and(this.belongsTo(controller), criteria)),
    );
    const rows = await tx
      .with(hits)
      .select({ object: o, match: hits.id })
      .from(o)
      .leftJoin(hits, eq(hits.id, o.id))
      .where(
        and(
          this.belongsTo(controller),
          inArray(o.fieldDeviceId, tx.select({ id: hits.device }).from(hits)),
        ),
      )
      .orderBy(asc(o.objectName));
    return {
      objects: rows.map((row) => row.object),
      matches: new Set(rows.flatMap(({ match }) => (match === null ? [] : [match]))),
    };
  }

  async objectsOfController(
    tx: TenantTx,
    controller: ControllerRef,
  ): Promise<ReadonlyArray<BacnetObjectRow>> {
    const o = bacnetObjects;
    return tx
      .select()
      .from(o)
      .where(and(eq(o.tenantId, controller.tenantId), eq(o.controllerId, controller.id)))
      .orderBy(asc(o.objectName));
  }

  /** PR-18 · Nur Objekte mit eigenen Werten in derselben Reihenfolge wie die Gesamtprüfung. */
  async deviatingObjects(
    tx: TenantTx,
    controller: ControllerRef,
  ): Promise<ReadonlyArray<BacnetObjectRow>> {
    return tx
      .select()
      .from(bacnetObjects)
      .where(and(this.belongsTo(controller), isDeviation()))
      .orderBy(asc(bacnetObjects.objectName));
  }

  /** Belegte Positionen pro Apparat, Anlage und Controller (FA-502). */
  async positions(
    tx: TenantTx,
    controllerId: string,
    plantId: string,
    apparatus: string,
  ): Promise<ReadonlyArray<number>> {
    const rows = await tx
      .select({ position: fieldDevices.position })
      .from(fieldDevices)
      .where(
        and(
          eq(fieldDevices.controllerId, controllerId),
          eq(fieldDevices.plantId, plantId),
          eq(fieldDevices.apparatus, apparatus),
        ),
      );
    return rows.map((row) => row.position);
  }

  /** Namen, Stempel und Audit bleiben der vergebenen ID zugeordnet, unabhängig von der RETURNING-Reihenfolge. */
  private async insertDevices(tx: TenantTx, actor: Actor, batch: ReadonlyArray<DeviceInsertion>) {
    const keyed = batch.map((entry) => ({ id: randomUUID(), entry }));
    const inserted = await guarded(tx, async (savepoint) => {
      const devices = await savepoint
        .insert(fieldDevices)
        .values(
          keyed.map(({ id, entry: { values, stamps } }) => ({
            tenantId: actor.tenantId,
            id,
            ...values,
            enabledOptionals: [...values.enabledOptionals],
            ...(stamps ? importedStamp(stamps.device) : changeStamp(actor.actorId)),
          })),
        )
        .returning();
      const created: Array<ObjectAudit> = [];
      const all = keyed.flatMap(({ id, entry: { objects, values, stamps } }) =>
        objects.map((object) => ({
          tenantId: actor.tenantId,
          fieldDeviceId: id,
          controllerId: values.controllerId,
          ...columns(object),
          ...(stamps
            ? importedStamp(stamps.objects.get(object.objectName))
            : changeStamp(actor.actorId)),
        })),
      );
      for (const chunk of chunks(all)) {
        const rows = await savepoint
          .insert(bacnetObjects)
          .values([...chunk])
          .returning({ id: bacnetObjects.id, objectName: bacnetObjects.objectName });
        created.push(...rows.map(createAudit));
      }
      return { devices, created };
    });
    if (!inserted.ok) {
      return inserted;
    }
    await recordObjectAudit(tx, actor, inserted.value.created);
    return ok({ devices: inserted.value.devices, keyed });
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: FieldDeviceValues,
    objects: ReadonlyArray<MaterializedObject>,
  ): Promise<Result<FieldDeviceRow, WriteError>> {
    const entry = { values, objects };
    const inserted = await this.insertDevices(tx, actor, [entry]);
    if (!inserted.ok) {
      return inserted;
    }
    const device = inserted.value.devices[0];
    if (!device) {
      throw new Error("Feldgerät wurde nicht angelegt");
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, device.controllerId),
      entity: "field_device",
      entityId: device.id,
      operation: "create",
      version: device.version,
      oldValues: undefined,
      newValues: creationDetails(entry),
    });
    return ok(device);
  }

  /** T-02, NFA-105 · Nur für den B5-Import. Dessen Transaktion meldet das gemeinsame Live-Ereignis.
   * Einen blockierten Teilbereich bis zum einzelnen fehlerhaften Gerät teilen. Die frühere Zeile
   * hat bei einer Kollision wie beim sequenziellen Import Vorrang. */
  async importBatch(tx: TenantTx, actor: Actor, devices: ReadonlyArray<DeviceInsertion>) {
    // Gleiche Reihenfolge wie in der Datei, auch nach dem Aufteilen eines Konflikts.
    const results: Array<Result<undefined, WriteError>> = [];
    const insert = async (group: ReadonlyArray<DeviceInsertion>): Promise<void> => {
      if (!group.length) {
        return;
      }
      const result = await this.insertDevices(tx, actor, group);
      if (result.ok) {
        await recordAuditBatch(
          tx,
          actor,
          "field_device",
          result.value.keyed.map(({ id, entry }) => ({
            entityId: id,
            operation: "create",
            oldValues: undefined,
            newValues: creationDetails(entry),
          })),
        );
        for (let i = 0; i < group.length; i += 1) {
          results.push(ok(undefined));
        }
        return;
      }
      if (group.length === 1) {
        results.push(result);
        return;
      }
      const cut = Math.floor(group.length / 2);
      await insert(group.slice(0, cut));
      await insert(group.slice(cut));
    };
    for (const group of chunks(devices)) {
      await insert(group);
    }
    return results;
  }

  /** Gerät und Objekte in einem Schritt speichern («Alle speichern», FA-554). */
  async update(
    tx: TenantTx,
    actor: Actor,
    before: FieldDeviceRow,
    expectedVersion: number,
    values: FieldDeviceValues,
    objects: ReadonlyArray<MaterializedObject>,
  ): Promise<Result<FieldDeviceRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const written = await guarded(tx, async (savepoint) => {
      const [device] = await savepoint
        .update(fieldDevices)
        .set({
          ...values,
          // Ein Speichern anderer Felder darf den ausgeblendeten Altwert weder löschen noch bestätigen.
          roomNumber: before.roomNumberConfirmed
            ? values.roomNumber
            : (values.roomNumber ?? undefined),
          roomNumberConfirmed: before.roomNumberConfirmed || values.roomNumber !== null,
          enabledOptionals: [...values.enabledOptionals],
          version: sql`${fieldDevices.version} + 1`,
          updatedAt: sql`now()`,
          ...changeStamp(actor.actorId),
        })
        .where(and(eq(fieldDevices.id, before.id), eq(fieldDevices.version, expectedVersion)))
        .returning();
      if (device === undefined) {
        return undefined;
      }
      const existing = await savepoint
        .select()
        .from(bacnetObjects)
        .where(eq(bacnetObjects.fieldDeviceId, before.id));
      const byKey = new Map(existing.map((row) => [key(row), row]));
      const wanted = new Set(objects.map(key));
      const removedRows = existing.filter((row) => !wanted.has(key(row)));
      const removed = removedRows.map((row) => row.id);
      for (const chunk of chunks(removed)) {
        await savepoint.delete(bacnetObjects).where(inArray(bacnetObjects.id, [...chunk]));
      }
      // Zuerst umbenennen, dann einfügen: ein neuer Name darf nicht mit einem alten Namen desselben Geräts kollidieren.
      const audit: Array<ObjectAudit> = removedRows.map((row) => ({
        objectId: row.id,
        operation: "delete",
        oldValues: { objectName: row.objectName, fieldDeviceId: before.id },
        newValues: undefined,
      }));
      for (const object of objects) {
        const row = byKey.get(key(object));
        if (row !== undefined) {
          const changes = updateAudit(row.id, toBacnetObject(row), object);
          const stamp = changeStamp(actor.actorId);
          audit.push(...changes);
          await savepoint
            .update(bacnetObjects)
            .set({
              ...columns(object),
              version: sql`${bacnetObjects.version} + 1`,
              updatedAt: sql`now()`,
              // AU/AV nur, wenn sich am Objekt etwas geändert hat (FA-106).
              changedAt: changes.length > 0 ? stamp.changedAt : bacnetObjects.changedAt,
              changedByCode: changes.length > 0 ? stamp.changedByCode : bacnetObjects.changedByCode,
            })
            .where(eq(bacnetObjects.id, row.id));
        }
      }
      const added = objects.filter((object) => !byKey.has(key(object)));
      for (const chunk of chunks(added)) {
        const rows = await savepoint
          .insert(bacnetObjects)
          .values(
            chunk.map((object) => ({
              tenantId: actor.tenantId,
              fieldDeviceId: before.id,
              controllerId: values.controllerId,
              ...columns(object),
              ...changeStamp(actor.actorId),
            })),
          )
          .returning({ id: bacnetObjects.id, objectName: bacnetObjects.objectName });
        audit.push(...rows.map(createAudit));
      }
      return {
        audit,
        device: forEditing(device),
        removed: removed.length,
        removedNames: removedRows.map((row) => row.objectName),
        added: added.length,
      };
    });
    if (!written.ok) {
      return written;
    }
    if (written.value === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const { device, removed, removedNames, added, audit } = written.value;
    await recordObjectAudit(tx, actor, audit);
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, device.controllerId),
      entity: "field_device",
      entityId: device.id,
      operation: "update",
      version: device.version,
      oldValues: {
        position: before.position,
        textIndividual: before.textIndividual,
        ...roomAudit(before),
        templateVersion: before.templateVersion,
        // Entfernte Objekte bleiben mit Namen nachvollziehbar (FA-513).
        removedObjectNames: removedNames.join(", "),
      },
      newValues: {
        position: device.position,
        textIndividual: device.textIndividual,
        ...roomAudit(device),
        templateVersion: device.templateVersion,
        objects: objects.length,
        added,
        removed,
      },
    });
    return ok(device);
  }

  async delete(
    tx: TenantTx,
    actor: Actor,
    before: FieldDeviceRow,
    expectedVersion: number,
    objects: ReadonlyArray<{ readonly id: string; readonly objectName: string }>,
  ): Promise<Result<undefined, WriteError>> {
    const [row] = await tx
      .delete(fieldDevices)
      .where(and(eq(fieldDevices.id, before.id), eq(fieldDevices.version, expectedVersion)))
      .returning({ id: fieldDevices.id });
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, before.controllerId),
      entity: "field_device",
      entityId: before.id,
      operation: "delete",
      version: before.version,
      oldValues: {
        controllerId: before.controllerId,
        template: before.templatePattern,
        position: before.position,
        objects: objects.length,
      },
      newValues: undefined,
    });
    // Gelöschte Object Names gehören ins Protokoll (FA-513), pro Objekt mit seiner Historie (FA-704).
    await recordObjectAudit(
      tx,
      actor,
      objects.map((object) => ({
        objectId: object.id,
        operation: "delete",
        oldValues: { objectName: object.objectName, fieldDeviceId: before.id },
        newValues: undefined,
      })),
    );
    return ok(undefined);
  }

  private belongsTo(controller: ControllerRef) {
    return and(
      eq(bacnetObjects.tenantId, controller.tenantId),
      eq(bacnetObjects.controllerId, controller.id),
    );
  }

  /** Ohne weitere Auswahl liefert and() undefined. Seiten und Fehlerprüfung verwenden denselben Filter. */
  private criteria(filter: ObjectFilter): SQL | undefined {
    const query = filter.query?.trim();
    return and(
      sheetFilter(filter.mstpDeviceId),
      filter.type === undefined ? undefined : eq(bacnetObjects.type, filter.type),
      filter.plantId === undefined ? undefined : eq(fieldDevices.plantId, filter.plantId),
      filter.responsibility === undefined
        ? undefined
        : eq(bacnetObjects.responsibility, filter.responsibility),
      filter.deviation === true ? isDeviation() : undefined,
      filter.fieldDeviceIds === undefined
        ? undefined
        : inArray(
            bacnetObjects.fieldDeviceId,
            filter.fieldDeviceIds.length === 0 ? [NO_ID] : [...filter.fieldDeviceIds],
          ),
      query === undefined || query === ""
        ? undefined
        : or(
            ilike(bacnetObjects.objectName, `%${escapeLike(query)}%`),
            ilike(bacnetObjects.description, `%${escapeLike(query)}%`),
          ),
    );
  }

  /** Seite der Objektliste mit Gesamtzahl (FA-552, NFA-102). */
  async objectPage(
    tx: TenantTx,
    controller: ControllerRef,
    filter: ObjectFilter,
    page: { readonly offset: number; readonly limit: number },
  ): Promise<{ readonly total: number; readonly rows: ReadonlyArray<BacnetObjectRow> }> {
    const where = and(this.belongsTo(controller), this.criteria(filter));
    // Gesamtzahl und Treffer aus demselben Scan, auch bei teurer Freitextsuche.
    const rows = await tx
      .select({ object: bacnetObjects, total: sql<number>`count(*) over ()`.mapWith(Number) })
      .from(bacnetObjects)
      .innerJoin(fieldDevices, eq(fieldDevices.id, bacnetObjects.fieldDeviceId))
      .where(where)
      .orderBy(asc(bacnetObjects.objectName))
      .offset(page.offset)
      .limit(page.limit);
    if (rows.length === 0 && page.offset > 0) {
      // Hinter der letzten Seite fehlt die Fensterzahl. Die UI benötigt sie für den Rücksprung.
      const [total] = await tx
        .select({ value: count() })
        .from(bacnetObjects)
        .innerJoin(fieldDevices, eq(fieldDevices.id, bacnetObjects.fieldDeviceId))
        .where(where);
      return { total: total?.value ?? 0, rows: [] };
    }
    return { total: rows[0]?.total ?? 0, rows: rows.map((row) => row.object) };
  }

  /** Objekt-IDs eines Controllers, die zu den angegebenen gehören; fremde IDs fallen weg. */
  async objectsByIds(
    tx: TenantTx,
    controllerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<BacnetObjectRow>> {
    if (ids.length === 0) {
      return [];
    }
    return tx
      .select()
      .from(bacnetObjects)
      .where(
        and(eq(bacnetObjects.controllerId, controllerId), inArray(bacnetObjects.id, [...ids])),
      );
  }

  /** Ein Feld für mehrere Objekte setzen; ein Ereignis mit Geltungsbereich (FA-514, AGENTS.md). */
  async bulkUpdate(
    tx: TenantTx,
    actor: Actor,
    controllerId: string,
    ids: ReadonlyArray<string>,
    change: BulkField,
  ): Promise<number> {
    let updated = 0;
    const audit: Array<ObjectAudit> = [];
    for (const chunk of chunks(ids)) {
      const previous = new Map(
        (
          await tx
            .select()
            .from(bacnetObjects)
            .where(
              and(
                eq(bacnetObjects.controllerId, controllerId),
                inArray(bacnetObjects.id, [...chunk]),
              ),
            )
        ).map((row) => [row.id, row]),
      );
      const rows = await tx
        .update(bacnetObjects)
        .set({
          ...bulkSet(change),
          version: sql`${bacnetObjects.version} + 1`,
          updatedAt: sql`now()`,
          ...bulkStamp(change, actor.actorId),
        })
        .where(
          and(eq(bacnetObjects.controllerId, controllerId), inArray(bacnetObjects.id, [...chunk])),
        )
        .returning();
      updated += rows.length;
      for (const row of rows) {
        const old = previous.get(row.id);
        if (old !== undefined) {
          audit.push(...updateAudit(row.id, toBacnetObject(old), toBacnetObject(row)));
        }
      }
    }
    await recordObjectAudit(tx, actor, audit);
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, controllerId),
      entity: "bacnet_object",
      operation: "bulk-update",
      scope: { controllerId, objects: String(updated) },
      oldValues: undefined,
      newValues: { field: change.field, value: change.value === null ? "" : String(change.value) },
    });
    return updated;
  }

  /** Version der Geräte nach einer Massenänderung anheben (optimistische Sperre, FA-514). */
  async touchDevices(tx: TenantTx, ids: ReadonlyArray<string>): Promise<void> {
    for (const chunk of chunks(ids)) {
      await tx
        .update(fieldDevices)
        .set({ version: sql`${fieldDevices.version} + 1`, updatedAt: sql`now()` })
        .where(inArray(fieldDevices.id, [...chunk]));
    }
  }

  /** Überschreibungen nach einer Massenänderung neu setzen (sie hängen vom Vorlagenwert ab). */
  async setOverrides(
    tx: TenantTx,
    entries: ReadonlyArray<{
      readonly id: string;
      readonly overrides: ReadonlyArray<OverridableField>;
    }>,
  ): Promise<void> {
    for (const entry of entries) {
      await tx
        .update(bacnetObjects)
        .set({ overrides: [...entry.overrides] })
        .where(eq(bacnetObjects.id, entry.id));
    }
  }
}

const NO_ID = "00000000-0000-0000-0000-000000000000";

function escapeLike(value: string): string {
  return value.replaceAll(/[\\%_]/g, (character) => `\\${character}`);
}
