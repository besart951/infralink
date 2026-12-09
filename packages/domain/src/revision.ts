import type { OverridableField } from "./deviation.ts";
import type { BacnetObject } from "./model.ts";
import type { HwPointCounts } from "./values.ts";

/**
 * Revisionen, Vergleich, Bestätigung von Abweichungen und Änderungshistorie pro Objekt (Pflichtenheft 2.4, 4.7,
 * FA-703, FA-704, PR-18).
 */

/** Felder eines BACnet-Objekts, die eine Revision festhält und der Vergleich zeigt. */
export const SNAPSHOT_FIELDS = [
  "objectName",
  "description",
  "stateText",
  "notificationClass",
  "alarmDefinition",
  "refObject",
  "hwPoints",
  "gmsVisible",
  "bmk",
  "unit",
  "remark",
  "instanceNumber",
  "responsibility",
] as const;
export type SnapshotField = (typeof SNAPSHOT_FIELDS)[number];

export type SnapshotValue = string | number | boolean | HwPointCounts | null;

/** Ein BACnet-Objekt im festgehaltenen Stand; `id` bleibt über Umbenennungen gleich. */
export type SnapshotObject = {
  readonly id: string;
  readonly fieldDevice: string;
  readonly type: string;
  readonly address: number;
  readonly objectName: string;
  readonly description: string;
  readonly stateText: string | null;
  readonly notificationClass: number | null;
  readonly alarmDefinition: string | null;
  readonly refObject: string | null;
  readonly hwPoints: HwPointCounts;
  readonly gmsVisible: boolean;
  readonly bmk: string | null;
  readonly unit: string | null;
  readonly remark: string | null;
  readonly instanceNumber: number | null;
  readonly responsibility: string;
};

export type RevisionSnapshot = {
  readonly objects: ReadonlyArray<SnapshotObject>;
};

/** Objekt mit Feldgerätename, wie es die Datenbank für eine Revision liefert. */
export function snapshotObject(
  id: string,
  fieldDevice: string,
  object: BacnetObject,
): SnapshotObject {
  return {
    id,
    fieldDevice,
    type: object.type,
    address: object.address,
    objectName: object.objectName,
    description: object.description,
    stateText: object.stateText ?? null,
    notificationClass: object.notificationClass ?? null,
    alarmDefinition: object.alarmDefinition ?? null,
    refObject: object.refObject ?? null,
    hwPoints: object.hwPoints,
    gmsVisible: object.gmsVisible,
    bmk: object.bmk ?? null,
    unit: object.unit ?? null,
    remark: object.remark ?? null,
    instanceNumber: object.instanceNumber ?? null,
    responsibility: object.responsibility,
  };
}

export type FieldChange = {
  readonly field: SnapshotField;
  readonly from: SnapshotValue;
  readonly to: SnapshotValue;
};

export type RevisionComparison = {
  readonly added: ReadonlyArray<SnapshotObject>;
  readonly removed: ReadonlyArray<SnapshotObject>;
  readonly changed: ReadonlyArray<{
    readonly before: SnapshotObject;
    readonly after: SnapshotObject;
    readonly changes: ReadonlyArray<FieldChange>;
  }>;
};

const HW_KEYS = ["DO", "AO", "DI", "AI"] as const;

/**
 * Gleichheit unabhängig von der Reihenfolge der Schlüssel: Eine Revision liegt als jsonb vor, und PostgreSQL
 * ordnet Schlüssel neu. Fehlende HW-Punkte zählen als 0.
 */
function same(a: SnapshotValue, b: SnapshotValue): boolean {
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    return HW_KEYS.every((key) => (a[key] ?? 0) === (b[key] ?? 0));
  }
  return a === b;
}

/** Ordinal statt `localeCompare`: unabhängig von Laufzeit und Sprache, damit Exporte reproduzierbar sind. */
function byName(a: SnapshotObject, b: SnapshotObject): number {
  return a.objectName < b.objectName ? -1 : a.objectName > b.objectName ? 1 : 0;
}

function auditText(value: SnapshotValue): string {
  if (value === null) {
    return "";
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Geänderte Felder zwischen zwei Ständen desselben Objekts. */
export function fieldChanges(
  before: SnapshotObject,
  after: SnapshotObject,
): ReadonlyArray<FieldChange> {
  return SNAPSHOT_FIELDS.flatMap((field) =>
    same(before[field], after[field]) ? [] : [{ field, from: before[field], to: after[field] }],
  );
}

/**
 * Vergleich zweier Stände (FA-703): hinzugefügte, entfernte und geänderte Objekte. Verglichen wird über die
 * Objekt-ID, damit eine Umbenennung (neuer IWS-Code) als Änderung des Namens erscheint, nicht als neues Objekt.
 */
export function compareSnapshots(from: RevisionSnapshot, to: RevisionSnapshot): RevisionComparison {
  const before = new Map(from.objects.map((object) => [object.id, object]));
  const after = new Map(to.objects.map((object) => [object.id, object]));
  return {
    added: to.objects.filter((object) => !before.has(object.id)).toSorted(byName),
    removed: from.objects.filter((object) => !after.has(object.id)).toSorted(byName),
    changed: to.objects
      .flatMap((object) => {
        const previous = before.get(object.id);
        if (previous === undefined) {
          return [];
        }
        const changes = fieldChanges(previous, object);
        return changes.length === 0 ? [] : [{ before: previous, after: object, changes }];
      })
      .toSorted((a, b) => byName(a.after, b.after)),
  };
}

/** Bezeichnung der n-ten Revision eines Controllers: A … Z, dann AA, AB … (wie Planrevisionen). */
export function revisionLetter(index: number): string {
  let rest = index;
  let letters = "";
  do {
    letters = String.fromCodePoint(65 + (rest % 26)) + letters;
    rest = Math.floor(rest / 26) - 1;
  } while (rest >= 0);
  return letters;
}

/** Vorschlag für den Namen einer Revision bei Freigabe oder Abnahme (Pflichtenheft 2.4). */
export function suggestRevisionName(index: number, kind: "release" | "acceptance"): string {
  return `Rev. ${revisionLetter(index)} ${kind === "release" ? "Freigabe Phase 3" : "Abnahme"}`;
}

/**
 * Bestätigte Abweichung (PR-18): der Prüfer hat genau diesen Wert gesehen. Ändert sich der Wert danach, ist die
 * Bestätigung nicht mehr gültig und die Abweichung wieder offen.
 */
export type DeviationConfirmation = {
  readonly objectId: string;
  /** Feldname oder «custom» für ein eigenes Objekt. */
  readonly field: string;
  readonly value: string;
};

/** Wert, den eine Bestätigung festhält; für eigene Objekte der ganze Objektstand. */
export function confirmationValue(value: unknown): string {
  return JSON.stringify(value ?? null);
}

export function isConfirmed(
  confirmations: ReadonlyArray<DeviationConfirmation>,
  objectId: string,
  field: string,
  value: unknown,
): boolean {
  const current = confirmationValue(value);
  return confirmations.some(
    (entry) => entry.objectId === objectId && entry.field === field && entry.value === current,
  );
}

/** Geändertes Feld eines Objekts als Text, wie es das Audit-Log speichert (FA-704). */
export type AuditFieldChange = {
  readonly field: SnapshotField;
  readonly from: string;
  readonly to: string;
};

/** Felder, die das Audit-Log pro BACnet-Objekt festhält (FA-704). */
export function objectAuditChanges(
  before: SnapshotObject,
  after: SnapshotObject,
): ReadonlyArray<AuditFieldChange> {
  return fieldChanges(before, after).map((change) => ({
    field: change.field,
    from: auditText(change.from),
    to: auditText(change.to),
  }));
}

/** Abweichung eines Objekts von seiner Vorlage beim Prüfen (PR-18): ein überschriebenes Feld oder ein eigenes Objekt. */
export type ObjectDeviation = {
  readonly objectId: string;
  readonly objectName: string;
  readonly fieldDevice: string;
  readonly field: OverridableField | "custom";
  /** Wert, den eine Bestätigung festhält. */
  readonly value: string;
  /** Wert für die Anzeige. */
  readonly display: string;
  readonly confirmed: boolean;
};

function displayValue(value: string | number | boolean | undefined): string {
  return value === undefined ? "" : String(value);
}

/** Abweichungen eines Objekts mit Stand der Bestätigung; ohne Abweichung leer. */
export function objectDeviations(
  id: string,
  fieldDevice: string,
  object: BacnetObject & { readonly overrides: ReadonlyArray<OverridableField> },
  confirmations: ReadonlyArray<DeviationConfirmation>,
): ReadonlyArray<ObjectDeviation> {
  const base = { objectId: id, objectName: object.objectName, fieldDevice };
  if (object.origin === "custom") {
    // Ein eigenes Objekt gilt als Ganzes; jede spätere Änderung macht die Bestätigung ungültig.
    const snapshot = snapshotObject(id, fieldDevice, object);
    const value = confirmationValue({ ...snapshot, fieldDevice: undefined });
    return [
      {
        ...base,
        field: "custom",
        value,
        display: object.description,
        confirmed: confirmations.some(
          (entry) => entry.objectId === id && entry.field === "custom" && entry.value === value,
        ),
      },
    ];
  }
  return object.overrides.map((field) => {
    const current = object[field];
    return {
      ...base,
      field,
      value: confirmationValue(current),
      display: displayValue(current),
      confirmed: isConfirmed(confirmations, id, field, current),
    };
  });
}

const CSV_HEADER = [
  "Feldgerät",
  "Object Name",
  "Objekttyp",
  "Adresse",
  "Description",
  "Zustandstext",
  "Meldeklasse",
  "Alarm/Definition",
  "Referenzobjekt",
  "DO",
  "AO",
  "DI",
  "AI",
  "GMS sichtbar",
  "BMK",
  "Einheit",
  "Bemerkung",
  "Instanznummer",
  "Zuständigkeit",
] as const;

/** Feld für CSV mit Semikolon; Formeln werden entschärft, damit Excel nichts ausführt. */
function csvCell(value: string | number | boolean | null): string {
  if (value === null) {
    return "";
  }
  if (typeof value !== "string") {
    return typeof value === "boolean" ? (value ? "ja" : "nein") : String(value);
  }
  // Alles, was Excel als Formel lesen könnte, ausser reinen Zahlen wie «-5» (OWASP CSV Injection).
  const formula = /^[=+\-@\t\r]/.test(value) && !/^[-+]?\d+([.,]\d+)?$/.test(value);
  const safe = formula ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * Flache Objektliste einer Revision als CSV (Pflichtenheft 6.5): Semikolon, UTF-8, sortiert nach Object Name,
 * damit derselbe Stand dieselbe Datei ergibt.
 */
export function revisionCsv(snapshot: RevisionSnapshot): string {
  const rows = snapshot.objects
    .toSorted(byName)
    .map((object) =>
      [
        object.fieldDevice,
        object.objectName,
        object.type,
        object.address,
        object.description,
        object.stateText,
        object.notificationClass,
        object.alarmDefinition,
        object.refObject,
        object.hwPoints.DO ?? 0,
        object.hwPoints.AO ?? 0,
        object.hwPoints.DI ?? 0,
        object.hwPoints.AI ?? 0,
        object.gmsVisible,
        object.bmk,
        object.unit,
        object.remark,
        object.instanceNumber,
        object.responsibility,
      ]
        .map(csvCell)
        .join(";"),
    );
  return [CSV_HEADER.join(";"), ...rows].join("\r\n") + "\r\n";
}
