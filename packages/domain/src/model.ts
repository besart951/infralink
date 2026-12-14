import type {
  B4EntryStatus,
  BacnetObjectType,
  ControllerStatus,
  HwPointCounts,
  NumberStatus,
  ObjectOrigin,
  Responsibility,
  RoomKind,
} from "./values.ts";

/**
 * Fachmodell als unveränderliche Datentypen (Pflichtenheft 3.1). Persistenz-IDs und Mandant ergänzt das Backend.
 * Bezeichner nach der Zuordnungstabelle in AGENTS.md.
 */

/** IWS-Code, z. B. B15; im Objektnamen B015. */
export type IwsCode = {
  readonly letter: string;
  readonly number: number;
};

/** Gebäudegruppe 001–999, n:m zu IWS-Codes. */
export type BuildingGroup = {
  readonly number: number;
  readonly name: string;
  readonly iwsCodes: ReadonlyArray<IwsCode>;
};

/** Schaltschrank, z. B. 228 1111 00 oder Medienschrank 228 6500.01. */
export type ControlCabinet = {
  readonly buildingGroup: number;
  /** Anlageart + Laufnummer der ersten Anlage, z. B. 1111. */
  readonly firstPlant: number;
  /** 0 für normale Schränke («00»), 1–99 für Medienschränke («.01»). */
  readonly suffix: number;
  readonly name: string;
  readonly roomNumber: string;
  readonly iwsCode: IwsCode;
  readonly status: NumberStatus;
};

/** Anlage, z. B. 228 2111: Gebäudegruppe + Anlageart (2 Stellen) + Laufnummer (2 Stellen). */
export type Plant = {
  readonly buildingGroup: number;
  /** Anlageart + Laufnummer, z. B. 2111. */
  readonly code: number;
  readonly name: string;
  readonly roomNumber: string;
  readonly status: NumberStatus;
};

/** Raum oder Zone pro Anlage, z. B. R03 = Raum 1-146. */
export type Room = {
  readonly kind: RoomKind;
  readonly index: number;
  readonly roomNumber: string;
  readonly name: string;
};

/** Kopfdaten eines SPS-Controllers (B-PAT). */
export type ControllerHeader = {
  readonly deviceInstance: number;
  readonly description: string;
  readonly location: string;
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly gateway: string;
  readonly vlan?: string;
};

/** SPS-Controller; gehört immer zu genau einem Schaltschrank (PR-21). */
export type SpsController = {
  /** Buchstabe A–Z, fortlaufend pro Schaltschrank. */
  readonly letter: string;
  readonly header: ControllerHeader;
  /** Codes der gesteuerten Anlagen, z. B. 1111, 1116. */
  readonly plants: ReadonlyArray<number>;
  readonly status: ControllerStatus;
};

/** MS/TP-Gerät unter einem Controller; GA-Gerät aus Controller-, MS/TP- und Geräteart-Buchstabe. */
export type MstpDevice = {
  readonly letter: string;
  readonly deviceTypeLetter: string;
  readonly name: string;
};

/** Anlageteil aus B4, dreistellig, z. B. Zul, R01. */
export type SystemPart = {
  readonly code: string;
  readonly text: string;
};

/** Apparat aus B4, dreistellig, z. B. Vtl, Ven. */
export type Apparatus = {
  readonly code: string;
  readonly text: string;
};

/** Bereich von Anlagecodes (Anlageart + Laufnummer), z. B. 1111–1399 Klima- und Lüftungsanlagen. */
export type PlantCodeRange = { readonly from: number; readonly to: number };

/** Erlaubte Kombination Anlageteil + Apparat für einen Anlageart-Bereich (Abgleich_Hierarchie B4). */
export type B4Combination = {
  readonly plantCodeRange: PlantCodeRange;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly status: B4EntryStatus;
};

/** Objekt einer Vorlage (Definition AT Funktionen). */
export type TemplateObject = {
  readonly type: BacnetObjectType;
  /** Nummer der Adresse, z. B. 1 für AI01. */
  readonly address: number;
  readonly textFix: string;
  readonly stateText?: string;
  readonly notificationClass?: number;
  readonly alarmDefinition?: string;
  readonly refObject?: string;
  /** HW-Punkte als Anzahl pro Typ, wie Excel-Spalten AP–AS (PR-20). */
  readonly hwPoints: HwPointCounts;
  readonly unit?: string;
  /** Bemerkung aus der Vorlage, wird zur Bemerkung des Objekts (Spalte AT, FA-511). */
  readonly remark?: string;
  readonly gmsVisible: boolean;
  readonly optional: boolean;
  /** Gruppe optionaler Objekte aus der Kopfzeile, z. B. «(Bei 2 Pumpen)». */
  readonly optionalGroup?: string;
  readonly responsibility: Responsibility;
};

/** Vorlage, z. B. AaaPueNN; versioniert in der Katalogversion. */
export type ObjectDataTemplate = {
  readonly pattern: string;
  readonly title: string;
  readonly version: number;
  readonly objects: ReadonlyArray<TemplateObject>;
};

/** Feldgeräte-Spezifikation (Pflichtenheft 3.2); leer erlaubt bis Phase 5. */
export type FieldDeviceSpecification = {
  readonly supplier?: string;
  readonly make?: string;
  readonly model?: string;
  readonly kind?: string;
  readonly size?: string;
  readonly mountingLocation?: string;
  readonly phases?: string;
  readonly currentType?: string;
  readonly current?: string;
  readonly power?: string;
  readonly speed?: string;
};

/** Feldgerät; gehört zu Controller (bzw. MS/TP-Gerät) und Anlage, hat BACnet-Objekte. */
export type FieldDevice = {
  readonly plant: number;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
  /** Raum-Nr. gehört zum Feldgerät, nie zum BACnet-Objekt. */
  readonly roomNumber?: string;
  readonly textIndividual?: string;
  readonly bmk?: string;
  readonly responsibility: Responsibility;
  readonly template: { readonly pattern: string; readonly version: number };
  /** Eingeschaltete optionale Objekte als Adressen wie BI20 (FA-504). */
  readonly enabledOptionals: ReadonlyArray<string>;
  /** Ausgefüllte Platzhalter pro Objektadresse (FA-508). */
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
  readonly specification: FieldDeviceSpecification;
  readonly objects: ReadonlyArray<BacnetObject>;
};

/** Felder, in denen Vorlagen Platzhalter `???` enthalten: Alarm/Definition (Spalte AN) und Bemerkung (Spalte AT). */
export const PLACEHOLDER_FIELDS = ["alarmDefinition", "remark"] as const;
export type PlaceholderField = (typeof PLACEHOLDER_FIELDS)[number];

/** Werte für `???` eines Objekts, pro Feld in der Reihenfolge ihres Vorkommens. */
export type PlaceholderValues = Readonly<Partial<Record<PlaceholderField, ReadonlyArray<string>>>>;

/** Eigene Bezeichnungen einer B5-Objektzeile (J, K und der Text vor R/S in Q). */
export type ObjectDesignation = {
  readonly systemPartText: string;
  readonly apparatusText: string;
  readonly prefix: string;
  /** Nur wenn das Formelergebnis Q vom Anfang der Description abweicht. */
  readonly columnQ?: string;
};

/** B5-Quelle für D und AO. Die Nummer ist nur ein Hinweis und wird gegen die Zielversion geprüft. */
export type B5StateSource = {
  readonly reference?: number;
  readonly blank?: { readonly text: boolean; readonly reference: boolean };
};

/** Materialisiertes BACnet-Objekt. Ohne Raum-Nr. */
export type BacnetObject = {
  readonly designation?: ObjectDesignation;
  readonly stateSource?: B5StateSource;
  readonly type: BacnetObjectType;
  readonly address: number;
  readonly objectName: string;
  readonly description: string;
  readonly textFix: string;
  readonly textIndividual?: string;
  readonly stateText?: string;
  readonly notificationClass?: number;
  readonly alarmDefinition?: string;
  readonly refObject?: string;
  readonly hwPoints: HwPointCounts;
  readonly gmsVisible: boolean;
  readonly bmk?: string;
  readonly unit?: string;
  readonly remark?: string;
  /** Grösse des Objekts, z. B. «KVS 50» (Spalte BA auf der Objektzeile, Pflichtenheft 3.2). */
  readonly size?: string;
  readonly instanceNumber?: number;
  readonly responsibility: Responsibility;
  readonly origin: ObjectOrigin;
};
