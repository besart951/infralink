/**
 * Feste Wertemengen als `as const`-Unions (AGENTS.md). Gespeichert und gefiltert wird der String.
 * Eine neue Variante muss überall, wo sie behandelt wird, einen Compile-Fehler auslösen: dafür `assertNever`.
 */

/** BACnet-Objekttypen in der Reihenfolge der B5-Spalten W–AK. */
export const BACNET_OBJECT_TYPES = [
  "AI",
  "AO",
  "AV",
  "BI",
  "BO",
  "BV",
  "MI",
  "MO",
  "MV",
  "CA",
  "EE",
  "LP",
  "NC",
  "SC",
  "TL",
] as const;
export type BacnetObjectType = (typeof BACNET_OBJECT_TYPES)[number];

/** Hardware-Datenpunkte in der Reihenfolge der B5-Spalten AP–AS. */
export const HW_POINTS = ["DO", "AO", "DI", "AI"] as const;
export type HwPoint = (typeof HW_POINTS)[number];

/**
 * Anzahl HW-Punkte pro Typ an einem BACnet-Objekt, wie Excel-Spalten AP–AS (PR-20):
 * BO01 Freigabe { DO: 1, DI: 1 }, MI01 Betriebswahl { DI: 3 }. Fehlende Typen zählen 0.
 */
export type HwPointCounts = Readonly<Partial<Record<HwPoint, number>>>;

/** PR-20 · Gleiche Anzahl je Typ in AP–AS. Die Vorlage lässt Nullwerte aus, die Datenbank liefert sie mit. */
export function sameHwPoints(a: HwPointCounts, b: HwPointCounts): boolean {
  return HW_POINTS.every((point) => (a[point] ?? 0) === (b[point] ?? 0));
}

/** Summe aller HW-Punkte eines Objekts. */
export function totalHwPoints(counts: HwPointCounts): number {
  return HW_POINTS.reduce((sum, point) => sum + (counts[point] ?? 0), 0);
}

/** Stellen der Objektadresse: zweistellig, bei NC dreistellig = Meldeklasse (`_NC007`, Pflichtenheft 3.4). */
export function addressWidth(type: BacnetObjectType): 2 | 3 {
  return type === "NC" ? 3 : 2;
}

/** Zuständigkeit: Planer (SIA-Phase 3) oder Unternehmer (SIA-Phase 5). */
export const RESPONSIBILITIES = ["P", "U"] as const;
export type Responsibility = (typeof RESPONSIBILITIES)[number];

export const COMPANY_TYPES = ["owner", "planner", "contractor"] as const;
/** Firmentyp: Bauherr, Planer, Unternehmer (Pflichtenheft 2.3). */
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const ROLES = [
  "tenant-admin",
  "owner",
  "planner-admin",
  "planner",
  "contractor-admin",
  "contractor",
  "read-only",
] as const;
/** Rollen nach Pflichtenheft 2.3. */
export type Role = (typeof ROLES)[number];

export const PROJECT_PHASES = ["phase-3", "phase-5"] as const;
/** SIA-Phasen, in denen InfraLink bearbeitet wird. */
export type ProjectPhase = (typeof PROJECT_PHASES)[number];

export const PROJECT_STATUSES = ["open", "closed"] as const;
/** Ein Projekt ist aktiv, bis es abgeschlossen wird (FA-304, geklärt am 8.12.2026). */
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const CONTROLLER_STATUSES = [
  "draft",
  "review-phase-3",
  "released-phase-3",
  "execution-phase-5",
  "review-phase-5",
  "accepted",
] as const;
/** Status pro SPS-Controller (Pflichtenheft 2.4). */
export type ControllerStatus = (typeof CONTROLLER_STATUSES)[number];

export const NUMBER_STATUSES = ["provisional", "confirmed"] as const;
/** Schaltschrank- und Anlagenummern bleiben provisorisch, bis die IH-Koordination sie bestätigt (FA-203, FA-204). */
export type NumberStatus = (typeof NUMBER_STATUSES)[number];

export const B4_ENTRY_STATUSES = ["active", "retiring"] as const;
/** B4-Einträge sind aktiv oder auslaufend; auslaufende sind für neue Geräte nicht wählbar (FA-404). */
export type B4EntryStatus = (typeof B4_ENTRY_STATUSES)[number];

/** Herkunft eines B4-Eintrags: aus der Mastervorlage oder aus einem freigegebenen Antrag (FA-407). */
export const B4_ENTRY_ORIGINS = ["master", "request"] as const;
export type B4EntryOrigin = (typeof B4_ENTRY_ORIGINS)[number];

export const OBJECT_ORIGINS = ["template", "custom"] as const;
/** Herkunft eines BACnet-Objekts: aus der Vorlage oder eigenes Objekt (FA-507). */
export type ObjectOrigin = (typeof OBJECT_ORIGINS)[number];

export const ROOM_KINDS = ["R", "Z"] as const;
/** Raum (Rnn) oder Zone (Znn). */
export type RoomKind = (typeof ROOM_KINDS)[number];

/** Prüft, ob ein String zu einer Wertemenge gehört, und verengt den Typ. */
export function isOneOf<const T extends ReadonlyArray<string>>(
  values: T,
  value: string,
): value is T[number] {
  return values.includes(value);
}

/** Erzwingt exhaustive `switch`-Anweisungen: wird nur bei einer unbehandelten Variante erreicht. */
export function assertNever(value: never): never {
  throw new Error(`Unbehandelte Variante: ${String(value)}`);
}
