import { FZAG_NAMING_SCHEME } from "./naming.ts";
import type { NamingScheme } from "./naming.ts";
import { isRoomOrZone } from "./b4.ts";
import { suggestRoomNumber } from "./numbering.ts";
import { isB5Unit } from "./catalog-import.ts";
import type { CatalogContent } from "./catalog-diff.ts";
import type { StateTextEntry } from "./catalog-import.ts";
import type {
  B5StateSource,
  FieldDeviceSpecification,
  IwsCode,
  ObjectDesignation,
} from "./model.ts";
import { csvCell } from "./csv.ts";
import type { CabinetNumber } from "./formats.ts";
import { cabinetFileNumber, isBpatPlaceholder } from "./formats.ts";
import { objectAddress } from "./template.ts";
import type { BacnetObjectType, HwPoint, HwPointCounts, Responsibility } from "./values.ts";
import { addressWidth, BACNET_OBJECT_TYPES, isOneOf } from "./values.ts";

/**
 * Layout eines B5-Blatts «Projekt Controller …» (Pflichtenheft 6.2, 6.4): Kopf in den Zeilen 1–17, Zähler in
 * Zeile 14, Daten ab Zeile 19, Spalten B–BG. Dieselben Spalten dienen dem Export und dem Import (ADR 0005).
 */

/** Zellwert eines B5-Blatts; `null` ist leer. Wahr/Falsch für die Prüfspalte M (Abgleich Hierarchie B4). */
export type B5Cell = string | number | boolean | Date | null;
export type B5Row = ReadonlyArray<B5Cell>;

/** Spaltenbuchstaben → Index ab 0 (A = 0). */
export function columnIndex(letters: string): number {
  let index = 0;
  for (const letter of letters) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  return index - 1;
}

/** Letzte Spalte des Blatts (BG). */
export const B5_LAST_COLUMN = columnIndex("BG");
/** Erste Datenzeile (1-basiert). */
export const B5_FIRST_DATA_ROW = 19;

/** Objekttypen in den Spalten W–AK, in dieser Reihenfolge. */
export const TYPE_COLUMNS: ReadonlyArray<readonly [BacnetObjectType, string]> = [
  ["AI", "W"],
  ["AO", "X"],
  ["AV", "Y"],
  ["BI", "Z"],
  ["BO", "AA"],
  ["BV", "AB"],
  ["MI", "AC"],
  ["MO", "AD"],
  ["MV", "AE"],
  ["CA", "AF"],
  ["EE", "AG"],
  ["LP", "AH"],
  ["NC", "AI"],
  ["SC", "AJ"],
  ["TL", "AK"],
];

/** HW-Punkte in den Spalten AP–AS (PR-20). */
export const HW_COLUMNS: ReadonlyArray<readonly [HwPoint, string]> = [
  ["DO", "AP"],
  ["AO", "AQ"],
  ["DI", "AR"],
  ["AI", "AS"],
];

/** Spezifikation des Feldgeräts in AW–BG. */
const SPECIFICATION_COLUMNS: ReadonlyArray<
  readonly [keyof FieldDeviceSpecification, string, string]
> = [
  ["supplier", "AW", "Lieferant"],
  ["make", "AX", "Fabrikat"],
  ["model", "AY", "Typ"],
  ["kind", "AZ", "Motor, Ventil, etc."],
  ["size", "BA", "Grösse"],
  ["mountingLocation", "BB", "Montageort"],
  ["phases", "BC", "Ph"],
  ["currentType", "BD", "AC/DC"],
  ["current", "BE", "I"],
  ["power", "BF", "P"],
  ["speed", "BG", "Drehz."],
];

/** «Kein Zustandstext» wie in der Mastervorlage: 16 Zustände mit «-». */
export const NO_STATE_TEXT = Array.from({ length: 16 }, () => "-").join("; ");

/** PR-14: Nur Nummern mit identischer Zustandsfolge aus dem Zielkatalog ausgeben. */
export function b2ReferenceLookup(entries: ReadonlyArray<StateTextEntry>) {
  const byNumber = new Map<number, string>();
  const lowest = new Map<string, number>();
  for (const { reference, text } of entries) {
    byNumber.set(reference, text);
    lowest.set(text, Math.min(reference, lowest.get(text) ?? reference));
  }
  return (text: string | undefined, preferred?: number) => {
    if (!text) {
      return undefined;
    }
    return preferred !== undefined && byNumber.get(preferred) === text
      ? preferred
      : lowest.get(text);
  };
}

export type B5Object = {
  readonly blankState?: B5StateSource["blank"];
  readonly designation?: ObjectDesignation;
  readonly objectName: string;
  readonly description: string;
  readonly type: BacnetObjectType;
  readonly address: number;
  /** BACnet-Instanz im Arbeitsstand, unabhängig von der B5-Adresse (PR-12). */
  readonly instanceNumber?: number | undefined;
  readonly textIndividual: string;
  readonly textFix: string;
  /** Zustandstext als Kurzform aus B2, z. B. «Aus; Ein». */
  readonly stateText: string | undefined;
  readonly stateTextReference: number | undefined;
  readonly notificationClass: number | undefined;
  readonly bmk: string | undefined;
  readonly gmsVisible: boolean;
  readonly responsibility: Responsibility;
  readonly refObject: string | undefined;
  readonly alarmDefinition: string | undefined;
  readonly hwPoints: HwPointCounts;
  readonly unit: string | undefined;
  readonly remark: string | undefined;
  /** Grösse des Objekts in BA der Objektzeile, z. B. «KVS 50» (Pflichtenheft 3.2). */
  readonly size?: string | undefined;
  readonly changedAt: Date | undefined;
  readonly changedBy: string | undefined;
};

export type B5Device = {
  readonly name: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly systemPartText: string;
  readonly apparatusText: string;
  readonly position: number;
  readonly textIndividual: string;
  readonly responsibility: Responsibility;
  readonly bmk: string | undefined;
  readonly specification: FieldDeviceSpecification;
  readonly changedAt: Date | undefined;
  readonly changedBy: string | undefined;
  /**
   * Kombination Anlageteil + Apparat in B4 der Katalogversion bekannt (PR-06); steht in Spalte M jeder
   * Objektzeile. Auslaufende Kombinationen sind bekannt (PR-07). Fehlt der Katalog, bleibt M leer.
   */
  readonly b4Known?: boolean;
  readonly objects: ReadonlyArray<B5Object>;
};

export type B5Plant = {
  readonly code: number;
  readonly name: string;
  readonly devices: ReadonlyArray<B5Device>;
};

export type B5Controller = {
  readonly gaDevice: string;
  /** Schaltschrank-Nr. wie in der Vorlage, z. B. «228_1111_00». */
  readonly cabinetNumber: string;
  readonly deviceName: string;
  readonly deviceInstance: number | undefined;
  readonly description: string;
  readonly location: string;
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly gateway: string;
  readonly iws: string;
  readonly buildingGroup: number;
  /** Anlageart/Laufnummer im Kopf (Q17), z. B. 1111. */
  readonly firstPlant: number;
  readonly plants: ReadonlyArray<B5Plant>;
};

/** B5-Modell als JSON, z. B. im Snapshot einer Revision: Zeitpunkte als ISO-Text (ADR 0005). */
type Jsonable<T> = T extends Date
  ? string
  : T extends ReadonlyArray<infer Item>
    ? ReadonlyArray<Jsonable<Item>>
    : T extends object
      ? { readonly [Key in keyof T]: Jsonable<T[Key]> }
      : T;

export type B5ControllerJson = Jsonable<B5Controller>;

function dateOf(value: string | undefined): Date | undefined {
  return value === undefined ? undefined : new Date(value);
}

/** Modell zum Speichern als JSON. */
export function b5ToJson(controller: B5Controller): B5ControllerJson {
  return {
    ...controller,
    plants: controller.plants.map((plant) => ({
      ...plant,
      devices: plant.devices.map((device) => ({
        ...device,
        changedAt: device.changedAt?.toISOString(),
        objects: device.objects.map((object) => ({
          ...object,
          changedAt: object.changedAt?.toISOString(),
        })),
      })),
    })),
  };
}

/** Modell aus JSON zurück, z. B. für den Export einer Revision. */
export function b5FromJson(controller: B5ControllerJson): B5Controller {
  return {
    ...controller,
    plants: controller.plants.map((plant) => ({
      ...plant,
      devices: plant.devices.map((device) => ({
        ...device,
        changedAt: dateOf(device.changedAt),
        objects: device.objects.map((object) => ({
          ...object,
          changedAt: dateOf(object.changedAt),
        })),
      })),
    })),
  };
}

/** IP-Adresse ohne führende Nullen (Pflichtenheft 6.4); unlesbare Werte bleiben, wie sie sind. */
export function withoutLeadingZeros(ip: string): string {
  const parts = ip.trim().split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))
    ? parts.map((part) => String(Number(part))).join(".")
    : ip.trim();
}

class RowBuilder {
  readonly #cells: Array<B5Cell> = Array.from({ length: B5_LAST_COLUMN + 1 }, () => null);

  set(letters: string, value: B5Cell | undefined): this {
    this.#cells[columnIndex(letters)] = value === undefined || value === "" ? null : value;
    return this;
  }

  build(): B5Row {
    return this.#cells;
  }
}

function row(): RowBuilder {
  return new RowBuilder();
}

function headerRows(
  controller: B5Controller,
  counts: ReadonlyMap<string, number>,
  compact = false,
): Array<B5Row> {
  const counters = row();
  for (const [, letters] of TYPE_COLUMNS) {
    counters.set(letters, counts.get(letters) ?? 0);
  }
  for (const [, letters] of HW_COLUMNS) {
    counters.set(letters, counts.get(letters) ?? 0);
  }
  for (const [, letters, label] of SPECIFICATION_COLUMNS) {
    counters.set(letters, label);
  }
  const titles = row()
    .set("B", "BACnet Object Name")
    .set("C", "Description")
    .set(
      "D",
      compact
        ? "State Text (B2)"
        : "State Text (Tabelle der Zustandstexte) / (B2) / \r\nState " +
            Array.from({ length: 16 }, (_, i) => `[${i + 1}]`).join(";"),
    )
    .set("E", "Notification")
    .set("F", "BMK")
    .set("G", "GMS Sichtbar")
    .set(
      "H",
      compact
        ? "Erstellen von Planer P Unternehmer U"
        : "Erstellen von\r\nPlaner P\r\nUnternehmer U",
    )
    .set("I", compact ? "Doublettenkontrolle" : "Doubletten-\r\nkontrolle")
    .set("N", compact ? "Anlageteil" : "Anlage-teil")
    .set("O", "Apparat")
    .set("P", "/ (B4)")
    .set("Q", "Description - Bezeichnung")
    .set("T", "Anzahl Zeichen")
    .set("U", "Aggregat")
    .set("V", "Pos.")
    .set("W", "Objekte")
    .set("AL", "Adresse")
    .set("AM", "Ref.Obj.")
    .set("AN", "Alarm / Definition")
    .set("AO", "State Text")
    .set("AP", "HW-Datenpunkte")
    .set("AT", "Bemerkungen")
    .set("AU", "Änderung")
    .set("AV", "Index")
    .set("AW", "Feldgeräte");
  const subtitles = row()
    .set("E", "NC / (B3)")
    .set("J", "Anlageteil")
    .set("K", "Apparat")
    .set("Q", "Text-Anlageteil und Apparat")
    .set(
      "R",
      compact ? "Text-Individuell (nur wenn nötig)" : "Text-Individuell\r\n(nur wenn nötig)",
    )
    .set("S", "Text-Fix")
    .set("AO", "Ref. Nr.")
    .set("AW", "Spezifikation")
    .set("AZ", "Zusatzinformationen")
    .set("BC", "Elektro-Anschluss");
  for (const [type, letters] of TYPE_COLUMNS) {
    subtitles.set(letters, type);
  }
  for (const [point, letters] of HW_COLUMNS) {
    subtitles.set(letters, point);
  }
  return [
    row()
      .set("B", b5SheetName(controller.gaDevice))
      .set("J", "GA Funktionen (Definition Individuell)")
      .set("AW", "GA Feldgeräte (Definition Individuell)")
      .build(),
    row().set("B", "GA-Gerät:").set("C", controller.gaDevice).set("D", "Bemerkungen:").build(),
    row().set("B", "Schaltschrank-Nr.").set("C", controller.cabinetNumber).build(),
    row().set("B", "Device Name:").set("C", controller.deviceName).build(),
    row().set("B", "Device Instance:").set("C", controller.deviceInstance).build(),
    row().set("B", "Device Description:").set("C", controller.description).build(),
    row().set("B", "Device Location:").set("C", controller.location).build(),
    row().set("B", "IP-Adresse:").set("C", withoutLeadingZeros(controller.ipAddress)).build(),
    row().set("B", "Subnetz:").set("C", withoutLeadingZeros(controller.subnetMask)).build(),
    row().set("B", "Gateway").set("C", withoutLeadingZeros(controller.gateway)).build(),
    row().build(),
    titles.build(),
    subtitles.build(),
    counters.build(),
    ...plantHeader(controller, controller.firstPlant, undefined),
    row().build(),
  ];
}

function plantHeader(controller: B5Controller, plant: number, name: string | undefined) {
  return [
    row().set("N", "IWS Code:").set("Q", controller.iws).build(),
    row().set("N", "Gebäudegruppe:").set("Q", controller.buildingGroup).build(),
    row().set("N", "Anlageart/Laufnummer:").set("Q", plant).set("R", name).build(),
  ];
}

function position(value: number): string {
  return String(value).padStart(2, "0");
}

function deviceRow(device: B5Device): B5Row {
  const text = `${device.systemPartText} ${device.apparatusText}`;
  const builder = row()
    .set("B", device.name)
    .set("C", `${text} ${device.textIndividual} - ${device.systemPart} | ${device.apparatus}`)
    .set("F", device.bmk)
    .set("H", device.responsibility)
    .set("J", device.systemPartText)
    .set("K", device.apparatusText)
    .set("N", device.systemPart)
    .set("O", device.apparatus)
    .set("P", position(device.position))
    .set("Q", text)
    .set("R", device.textIndividual)
    .set("AU", device.changedAt)
    .set("AV", device.changedBy);
  for (const [key, letters] of SPECIFICATION_COLUMNS) {
    builder.set(letters, device.specification[key]);
  }
  return builder.build();
}

/** Bemerkung in AT: eine reine Einheit steht dort wie in der Vorlage, sonst die Bemerkung (6.3). */
function remarkCell(object: B5Object): string | undefined {
  const parts = [object.unit, object.remark].filter(
    (part): part is string => part !== undefined && part !== "",
  );
  return parts.length === 0 ? undefined : parts.join(" ");
}

/** Leerer Wert in Objektzeilen wie in der Mastervorlage (NC, Ref. Nr., HW-Punkte). */
const EMPTY = "-";

function objectRow(device: B5Device, object: B5Object): B5Row {
  const builder = row()
    .set("B", object.objectName)
    .set("C", object.description)
    .set("D", object.stateText ?? (object.blankState?.text ? null : NO_STATE_TEXT))
    // Leere Angaben stehen in der Vorlage als «-» (T-03: Import und Export ergeben dieselben Werte).
    .set("E", object.notificationClass ?? EMPTY)
    .set("F", object.bmk)
    .set("G", object.gmsVisible ? undefined : "Nein")
    .set("H", object.responsibility)
    .set("I", 1)
    .set("J", object.designation?.systemPartText ?? device.systemPartText)
    .set("K", object.designation?.apparatusText ?? device.apparatusText)
    .set("L", `${device.systemPart}${device.apparatus}`)
    .set("M", device.b4Known)
    .set("N", device.systemPart)
    .set("O", device.apparatus)
    .set("P", position(device.position))
    .set(
      "Q",
      object.designation?.columnQ ??
        object.designation?.prefix ??
        `${device.systemPartText} ${device.apparatusText}`,
    )
    .set("R", object.textIndividual)
    .set("S", object.textFix)
    .set("T", object.description.length)
    .set("AL", objectAddress(object.type, object.address))
    .set("AM", object.refObject)
    .set("AN", object.alarmDefinition)
    .set("AO", object.stateTextReference ?? (object.blankState?.reference ? null : EMPTY))
    .set("AT", remarkCell(object))
    .set("AU", object.changedAt)
    .set("AV", object.changedBy)
    .set("BA", object.size);
  for (const [type, letters] of TYPE_COLUMNS) {
    builder.set(letters, object.type === type ? 1 : "-");
  }
  for (const [point, letters] of HW_COLUMNS) {
    const count = object.hwPoints[point] ?? 0;
    builder.set(letters, count === 0 ? EMPTY : count);
  }
  return builder.build();
}

/** Zeile 14: Anzahl Objekte pro Typ und Summe der HW-Punkte (Pflichtenheft 6.4). */
function counters(controller: B5Controller): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const plant of controller.plants) {
    for (const device of plant.devices) {
      for (const object of device.objects) {
        const column = TYPE_COLUMNS.find(([type]) => type === object.type)?.[1];
        if (column !== undefined) {
          counts.set(column, (counts.get(column) ?? 0) + 1);
        }
        for (const [point, letters] of HW_COLUMNS) {
          counts.set(letters, (counts.get(letters) ?? 0) + (object.hwPoints[point] ?? 0));
        }
      }
    }
  }
  return counts;
}

/**
 * Blatt «Projekt Controller …» eines Controllers. Die Anlage aus dem Kopf (Q17) folgt direkt auf den Kopf, jede
 * weitere Anlage erhält einen Block mit IWS-Code, Gebäudegruppe und Anlageart wie in der Vorlage.
 */
export function b5ControllerRows(controller: B5Controller): ReadonlyArray<B5Row> {
  const rows: Array<B5Row> = headerRows(controller, counters(controller));
  const first = controller.plants.find((plant) => plant.code === controller.firstPlant);
  const others = controller.plants.filter((plant) => plant.code !== controller.firstPlant);
  for (const plant of [...(first === undefined ? [] : [first]), ...others]) {
    if (plant !== first) {
      rows.push(...plantHeader(controller, plant.code, plant.name));
    }
    for (const device of plant.devices) {
      rows.push(deviceRow(device));
      for (const object of device.objects) {
        rows.push(objectRow(device, object));
      }
    }
  }
  return rows;
}

/** Blattname wie in der Vorlage, z. B. «Projekt Controller BAA». */
export function b5SheetName(gaDevice: string): string {
  return `Projekt Controller ${gaDevice}`;
}

/**
 * Dateiname nach Nummerierungskatalog aus der Schaltschrank-Nr., Dokumentart 42 (Pflichtenheft 6.4), z. B.
 * `E_228_1111_42_GA-Objektliste_2026_12_07.xlsx`, Medienschrank `E_228_6500.01_42_…`. `day` als «YYYY-MM-DD».
 */
export function b5FileName(
  cabinetNumber: CabinetNumber,
  day: string,
  extension: "xlsx" | "xlsm",
): string {
  const group = String(cabinetNumber.buildingGroup).padStart(3, "0");
  const cabinet = cabinetFileNumber(cabinetNumber);
  return `E_${group}_${cabinet}_42_GA-Objektliste_${day.replaceAll("-", "_")}.${extension}`;
}

// ── CSV und Beilagen (Pflichtenheft 6.4, 6.5) ───────────────────────────────

function csvValue(value: B5Cell): string {
  if (value === null) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number") {
    return csvCell(value);
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }
  return value.toISOString();
}

/**
 * Flache Objektliste wie B5 (Pflichtenheft 6.5): Semikolon, UTF-8, Spalte «GA-Gerät» und danach B–BG mit den
 * Überschriften der Zeilen 12 und 13. Nur Objektzeilen; dieselben Daten ergeben dieselbe Datei.
 */
export function b5Csv(controllers: ReadonlyArray<B5Controller>): string {
  const lines: Array<string> = [];
  for (const controller of controllers) {
    const rows = b5ControllerRows(controller);
    if (lines.length === 0) {
      // Im CSV bleiben die Spaltenüberschriften einzeilig.
      const compact = headerRows(controller, new Map(), true);
      const titles = compact[11] ?? [];
      const subtitles = compact[12] ?? [];
      const header = ["GA-Gerät"];
      for (let index = columnIndex("B"); index <= B5_LAST_COLUMN; index += 1) {
        const parts = [titles[index], subtitles[index]].filter(
          (part): part is string => typeof part === "string" && part !== "",
        );
        header.push(parts.length === 0 ? letterOf(index) : parts.join(" "));
      }
      lines.push(header.map(csvValue).join(";"));
    }
    for (const row of rows.slice(B5_FIRST_DATA_ROW - 1)) {
      if (row[columnIndex("AL")] === null) {
        continue;
      }
      lines.push(
        [controller.gaDevice, ...row.slice(columnIndex("B"), B5_LAST_COLUMN + 1)]
          .map(csvValue)
          .join(";"),
      );
    }
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** Spaltenbuchstaben aus dem Index ab 0, z. B. 48 → «AW». */
function letterOf(index: number): string {
  let rest = index + 1;
  let letters = "";
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    letters = String.fromCharCode(65 + digit) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

/** Ein Blatt mit Namen und Zeilen, z. B. für die Beilagen im B5-Export. */
export type B5Sheet = { readonly name: string; readonly rows: ReadonlyArray<B5Row> };

/**
 * Beilagen B2, B3, B4 und die Vorlagen der Katalogversion als einfache Tabellen (Pflichtenheft 6.4). Sie dienen
 * zum Nachschlagen; massgebend bleibt die Katalogversion in InfraLink.
 */
export function catalogSheets(content: CatalogContent): ReadonlyArray<B5Sheet> {
  const templates: Array<B5Row> = [
    [
      "Muster",
      "Titel",
      "Version",
      "Adresse",
      "Text-Fix",
      "Zustandstext",
      "Meldeklasse",
      "Alarm / Definition",
      "Ref.Obj.",
      "DO",
      "AO",
      "DI",
      "AI",
      "Einheit",
      "Bemerkung",
      "GMS sichtbar",
      "Optional",
      "P/U",
    ],
  ];
  for (const template of content.templates) {
    for (const entry of template.objects) {
      templates.push([
        template.pattern,
        template.title,
        template.version,
        objectAddress(entry.type, entry.address),
        entry.textFix,
        entry.stateText ?? null,
        entry.notificationClass ?? null,
        entry.alarmDefinition ?? null,
        entry.refObject ?? null,
        entry.hwPoints.DO ?? null,
        entry.hwPoints.AO ?? null,
        entry.hwPoints.DI ?? null,
        entry.hwPoints.AI ?? null,
        entry.unit ?? null,
        entry.remark ?? null,
        entry.gmsVisible ? null : "Nein",
        entry.optional ? (entry.optionalGroup ?? "ja") : null,
        entry.responsibility,
      ]);
    }
  }
  return [
    { name: "Definition AT Funktionen", rows: templates },
    {
      name: "Beilage B2 | Zustandtexte",
      rows: [
        ["Ref. Nummer", "Zustandstext"],
        ...content.stateTexts.map((entry) => [entry.reference, entry.text]),
      ],
    },
    {
      name: "Beilage B3 | Meldeklassen",
      rows: [
        ["Meldeklasse", "Bezeichnung", "Kategorie"],
        ...content.notificationClasses.map((entry) => [entry.number, entry.name, entry.category]),
      ],
    },
    {
      name: "Beilage B4 | Bezeichnung",
      rows: [
        ["Anlageart von", "Anlageart bis", "Anlageteil", "Bezeichnung", "Apparat", "Bezeichnung"],
        ...content.combinations.map((entry) => [
          entry.plantCodeRange.from,
          entry.plantCodeRange.to,
          entry.systemPart,
          designationLookup(content.systemParts, entry.systemPart),
          entry.apparatus,
          designationLookup(content.apparatus, entry.apparatus),
        ]),
      ],
    },
  ];
}

function designationLookup(
  list: ReadonlyArray<{ readonly code: string; readonly name: string }>,
  code: string,
): string | null {
  return list.find((entry) => entry.code === code)?.name ?? null;
}

// ── Lesen (Pflichtenheft 6.2) ───────────────────────────────────────────────

/** Befund beim Lesen eines B5-Blatts; die Zeile ist 1-basiert wie in Excel. */
export type B5Issue = {
  readonly sheet: string;
  readonly row: number;
  readonly severity: "error" | "warning";
  readonly message: string;
};

export type B5ReadObject = B5Object & { readonly row: number };

export type B5ReadDevice = Omit<B5Device, "objects"> & {
  readonly row: number;
  readonly additionalHeaders?: ReadonlyArray<DeviceHeader>;
  /** Anlagecode aus dem Namen; fehlt er, die Anlage des Blocks (mit Befund). */
  readonly plant: number;
  readonly objects: ReadonlyArray<B5ReadObject>;
};

export type B5RoomProposal = {
  readonly key: string;
  readonly number: string | null;
  readonly devices: number;
  readonly texts: ReadonlyArray<string>;
};

/** FA-210. Ein Gerät zählt pro Anlage und Kürzel genau einmal. Bei widersprüchlichen
 * Köpfen ist keines der betroffenen Kürzel eindeutig, unabhängig von der Reihenfolge.
 * Ein zusätzlicher Kopf allein legt keinen weiteren Raum an. */
export function b5RoomProposals(
  devices: ReadonlyArray<
    Pick<B5ReadDevice, "plant" | "systemPart" | "textIndividual" | "additionalHeaders">
  >,
): ReadonlyArray<B5RoomProposal> {
  const groups = new Map<
    string,
    { devices: number; texts: Set<string>; ambiguous: boolean; assigned: boolean }
  >();
  for (const device of devices) {
    const headers = [device, ...(device.additionalHeaders ?? [])];
    const ambiguous = headers.some((header) => header.systemPart !== device.systemPart);
    const seen = new Set<string>();
    for (const header of headers) {
      if (!isRoomOrZone(header.systemPart)) {
        continue;
      }
      const key = `${device.plant} ${header.systemPart}`;
      const group = groups.get(key) ?? {
        devices: 0,
        texts: new Set<string>(),
        ambiguous: false,
        assigned: false,
      };
      if (!seen.has(key)) {
        group.devices += 1;
        seen.add(key);
      }
      group.ambiguous ||= ambiguous;
      group.assigned ||= header === device;
      if (header.textIndividual) {
        group.texts.add(header.textIndividual);
      }
      groups.set(key, group);
    }
  }
  return [...groups]
    .filter(([, group]) => group.assigned)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => {
      const texts = [...group.texts].toSorted();
      return {
        key,
        texts,
        number: group.ambiguous ? null : suggestRoomNumber(texts),
        devices: group.devices,
      };
    });
}

export type B5ReadController = Omit<B5Controller, "plants"> & {
  /** FA-207: ohne Beschriftung fehlt das Feld, mit leerer Zelle ist es ein leerer String. */
  readonly vlan?: string;
  readonly sheet: string;
  readonly iwsRow?: 15 | 16;
  readonly plantNames: ReadonlyMap<number, string>;
  readonly devices: ReadonlyArray<B5ReadDevice>;
};

/** FA-101: Das Trennzeichen ist ein wörtlicher Bestandteil des Mandantenschemas. */
export function b5ObjectSuffix(name: string, separator: string) {
  const match = /([A-Z]{2})(\d{2,3})$/.exec(name);
  if (!match || !name.endsWith(separator, match.index)) {
    return undefined;
  }
  return { start: match.index - separator.length, type: match[1], digits: match[2] };
}
const NOT_AVAILABLE = "#N/A";

/** Zelle als Text; Excel-Fehler wie #N/A gelten als leer und werden gemeldet. */
function cell(row: ReadonlyArray<string> | undefined, letters: string): string {
  const value = row?.[columnIndex(letters)] ?? "";
  return value.trim();
}

function optional(value: string): string | undefined {
  return value === "" || value === "-" || value === NOT_AVAILABLE ? undefined : value;
}

function numberOrUndefined(value: string): number | undefined {
  if (optional(value) === undefined) {
    return undefined;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** Nur ISO-Text (aus Datumszellen); andere Schreibweisen wie «07.12.2026» deutet JavaScript falsch. */
function dateOrUndefined(value: string): Date | undefined {
  if (optional(value) === undefined || !/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Zustandstext ohne die Füllzustände «-» am Ende; nur Füllzustände = kein Zustandstext. */
function stateTextOf(value: string): string | undefined {
  const trimmed = value.replace(/(?:;\s*-)+\s*;?\s*$/, "").trim();
  return trimmed === "" || trimmed === "-" || trimmed === NOT_AVAILABLE ? undefined : trimmed;
}

export function plantOfName(
  name: string,
  scheme: NamingScheme = FZAG_NAMING_SCHEME,
): number | undefined {
  // B015_228_2111_BAA_R03Vtl14 → 2111
  const part = name.split(scheme.separator)[scheme.segments.indexOf("plant")] ?? "";
  return /^\d{4}$/.test(part) ? Number(part) : undefined;
}

function waitingList(
  waiting: Map<string, Array<B5ReadObject>>,
  deviceName: string,
): Array<B5ReadObject> {
  const list = waiting.get(deviceName);
  if (list !== undefined) {
    return list;
  }
  const created: Array<B5ReadObject> = [];
  waiting.set(deviceName, created);
  return created;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** PR-20 und Speichergrenze der einzelnen smallint-Spalte. */
export function b5HwCount(raw: string): number | undefined {
  if (!raw || raw === "-") {
    return 0;
  }
  const amount = Number(raw);
  return /^\d+(?:\.0+)?$/.test(raw) && amount <= 32_767 ? amount : undefined;
}

function hwPointsOf(row: ReadonlyArray<string>): HwPointCounts {
  const counts: Partial<Record<HwPoint, number>> = {};
  for (const [point, letters] of HW_COLUMNS) {
    const value = b5HwCount(cell(row, letters));
    if (value !== undefined && value > 0) {
      counts[point] = value;
    }
  }
  return counts;
}

function specificationOf(row: ReadonlyArray<string>): FieldDeviceSpecification {
  const specification: Partial<Record<keyof FieldDeviceSpecification, string>> = {};
  for (const [key, letters] of SPECIFICATION_COLUMNS) {
    const value = optional(cell(row, letters));
    if (value !== undefined) {
      specification[key] = value;
    }
  }
  return specification;
}

function responsibilityOf(value: string): Responsibility {
  return value === "U" ? "U" : "P";
}

/** Gelesener Controller mit Befunden (Pflichtenheft 6.2). */
export type B5ReadResult = {
  readonly controller: B5ReadController;
  readonly issues: ReadonlyArray<B5Issue>;
  readonly blockers: ReadonlyArray<string>;
};

/** IWS-Code aus dem B5-Kopf, z. B. «B015» oder «B15». */
export function parseB5Iws(value: string): IwsCode | undefined {
  const [, letter, digits] = /^([A-Z])(\d{1,3})$/.exec(value.trim()) ?? [];
  return letter === undefined || digits === undefined || Number(digits) === 0
    ? undefined
    : { letter, number: Number(digits) };
}

/** Erst nach der Zuordnung auswerten, denn die Gerätezeile kann hinter dem Objekt stehen. */
function withObjectDesignation(
  object: B5ReadObject,
  device: Omit<B5ReadDevice, "objects">,
): B5ReadObject {
  const raw = object.designation;
  if (!raw) {
    return object;
  }
  const deviceText = `${device.systemPartText} ${device.apparatusText}`.trim();
  const suffix = [object.textIndividual, object.textFix].filter(Boolean).join(" ");
  let prefix = raw.prefix;
  if (!suffix) {
    prefix = object.description || prefix;
  } else if (object.description.endsWith(" " + suffix)) {
    prefix = object.description.slice(0, -suffix.length).trimEnd();
  }
  if (
    raw.systemPartText === device.systemPartText &&
    raw.apparatusText === device.apparatusText &&
    raw.prefix === deviceText &&
    prefix === deviceText
  ) {
    return { ...object, designation: undefined };
  }
  return {
    ...object,
    designation: prefix === raw.prefix ? raw : { ...raw, prefix, columnQ: raw.prefix },
  };
}

type DeviceHeader = {
  readonly row: number;
  readonly textIndividual: string;
  readonly systemPart: string;
  readonly apparatus: string;
};
type DeviceDraft = {
  additionalHeaders: Array<DeviceHeader>;
  device: Omit<B5ReadDevice, "objects">;
  objects: Array<B5ReadObject>;
};

export const B5_BLOCK_LABELS: ReadonlySet<string> = new Set([
  "IWS Code:",
  "Gebäudegruppe:",
  "Anlageart/Laufnummer:",
]);

export function hasB5MasterHeader(rows: ReadonlyArray<ReadonlyArray<string>>) {
  return (
    cell(rows[15], "B") === "IWS Code:" &&
    cell(rows[16], "B") === "Gebäudegruppe:" &&
    cell(rows[17], "B") === "Anlageart/Laufnummer:"
  );
}

/** T-02/T-03: Jeder Folgeblock kann unabhängig vom Kopf B/C/D oder N/Q/R verwenden. */
export function b5PlantBlock(row: ReadonlyArray<string>) {
  const normal = B5_BLOCK_LABELS.has(cell(row, "N"));
  if (!B5_BLOCK_LABELS.has(cell(row, "B"))) {
    return normal ? row : undefined;
  }
  const normalized = [...row];
  for (const [from, to] of [
    ["B", "N"],
    ["C", "Q"],
    ["D", "R"],
  ] as const) {
    normalized[columnIndex(to)] = row[columnIndex(from)] ?? "";
  }
  return normalized;
}

/**
 * Liest ein Blatt «Projekt Controller …» (Pflichtenheft 6.2). Zellen als Text, Index 0 = Spalte A; Datumswerte als
 * ISO-Text. Eine Zeile ohne Objekttyp-Endung ist ein Feldgerät, eine mit `_AI01` … `_TL99` (NC dreistellig) ein
 * BACnet-Objekt. «Optional»-Kopfzeilen gehören zum Feldgerät gleichen Namens und zählen nicht als Feldgerät.
 * Ein Objekt gehört zum Feldgerät, dessen Namen es trägt, auch wenn es weiter unten steht.
 */
export function readB5ControllerSheet(
  sheet: string,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  scheme: NamingScheme = FZAG_NAMING_SCHEME,
): B5ReadResult {
  const issues: Array<B5Issue> = [];
  const at = (line: number) => rows[line - 1];
  const head = (line: number) => cell(at(line), "C");
  const issue = (line: number, severity: B5Issue["severity"], message: string) =>
    issues.push({ sheet, row: line, severity, message });
  const blockers: Array<string> = [];
  const block = (line: number, message: string) => {
    issue(line, "error", message);
    blockers.push(`${sheet} Zeile ${line} ${message}`);
  };
  // T-02: Nur bei den drei eindeutigen Beschriftungen den Kopf der Mastervorlage lesen.
  const master = hasB5MasterHeader(rows);
  const iws = master ? head(16) : cell(at(15), "Q");
  const buildingGroup = numberOrUndefined(master ? head(17) : cell(at(16), "Q")) ?? 0;
  const firstPlant = numberOrUndefined(master ? head(18) : cell(at(17), "Q")) ?? 0;
  if (firstPlant === 0) {
    block(master ? 18 : 17, `Anlageart/Laufnummer in ${master ? "C18" : "Q17"} fehlt`);
  }
  const sameIws = (value: string) => {
    const given = parseB5Iws(value);
    const expected = parseB5Iws(iws);
    return (
      given !== undefined && given.letter === expected?.letter && given.number === expected.number
    );
  };
  if (master) {
    // Manche Mischblätter tragen zusätzlich den Kopf der fertigen Liste.
    for (const [line, label, matches] of [
      [15, "IWS Code:", sameIws(cell(at(15), "Q"))],
      [16, "Gebäudegruppe:", numberOrUndefined(cell(at(16), "Q")) === buildingGroup],
      [17, "Anlageart/Laufnummer:", numberOrUndefined(cell(at(17), "Q")) === firstPlant],
    ] as const) {
      if (cell(at(line), "N") === label && !matches) {
        block(line, `Widersprüchliche Kopfwerte in Q${line} und C${line + 1} (PR-02).`);
      }
    }
  }
  const plantNames = new Map<number, string>();
  const firstName = optional(master ? cell(at(18), "D") : cell(at(17), "R"));
  const bpat = (line: number, label: string) => {
    const value = head(line);
    if (value === "" && /^[A-Z]AA$/.test(head(2))) {
      issue(
        line,
        "warning",
        `${label} fehlt in C${line}. Bestehende Angaben bleiben erhalten. Für Phase 5 ergänzen (PR-17).`,
      );
    }
    if (isBpatPlaceholder(value)) {
      issue(
        line,
        "warning",
        `C${line} enthält einen Platzhalter. Wert bleibt offen, bestehende Kopfdaten bleiben erhalten (PR-17).`,
      );
      return "";
    }
    return value;
  };
  if (firstName !== undefined && firstPlant !== 0) {
    plantNames.set(firstPlant, firstName);
  }
  const drafts: Array<DeviceDraft> = [];
  const byName = new Map<string, DeviceDraft>();
  let plant = firstPlant;
  let current: DeviceDraft | undefined;
  // Namen aller Feldgerätezeilen, damit Objekte vor ihrem Gerät richtig zugeordnet werden.
  const laterDevices = new Set(
    rows.slice(B5_FIRST_DATA_ROW - 1).flatMap((data) => {
      const name = cell(data, "B");
      return name === "" ||
        b5ObjectSuffix(name, scheme.separator) ||
        cell(data, "C").startsWith("Optional")
        ? []
        : [name];
    }),
  );
  const waiting = new Map<string, Array<B5ReadObject>>();
  for (let line = B5_FIRST_DATA_ROW; line <= rows.length; line += 1) {
    const data = at(line) ?? [];
    const header = b5PlantBlock(data);
    if (B5_BLOCK_LABELS.has(cell(data, "B")) && B5_BLOCK_LABELS.has(cell(data, "N"))) {
      block(line, "Doppelter Anlagenblock in B/C und N/Q. Bitte Spaltenzuordnung klären (PR-02).");
      continue;
    }
    const label = cell(header, "N");
    const value = cell(header, "Q");
    if (label === "IWS Code:") {
      if (!sameIws(value)) {
        block(line, `IWS-Code «${value}» weicht vom Blattkopf «${iws}» ab (PR-02).`);
      }
      continue;
    }
    if (label === "Gebäudegruppe:") {
      if (numberOrUndefined(value) !== buildingGroup) {
        block(line, `Gebäudegruppe «${value}» weicht vom Blattkopf «${buildingGroup}» ab (PR-02).`);
      }
      continue;
    }
    if (label === "Anlageart/Laufnummer:") {
      const next = numberOrUndefined(value);
      if (!next || !Number.isInteger(next)) {
        block(line, "Anlageart/Laufnummer fehlt im Folgeblock oder ist ungültig (PR-08).");
        continue;
      }
      plant = next;
      const name = optional(cell(header, "R"));
      if (name !== undefined) {
        plantNames.set(plant, name);
      }
      continue;
    }
    const name = cell(data, "B");
    if (name === "") {
      continue;
    }
    const suffix = b5ObjectSuffix(name, scheme.separator);
    const type = suffix?.type;
    if (
      suffix === undefined ||
      type === undefined ||
      !isOneOf(BACNET_OBJECT_TYPES, type) ||
      suffix.digits?.length !== addressWidth(type)
    ) {
      if (name === NOT_AVAILABLE || cell(data, "C").startsWith("Optional")) {
        // «Optional»-Kopfzeile oder #N/A: gehört zum vorangehenden Feldgerät.
        if (name === NOT_AVAILABLE) {
          issue(line, "warning", "Zeile mit #N/A als Name übersprungen");
        }
        continue;
      }
      const existing = byName.get(name);
      if (existing !== undefined) {
        // Gleicher Name ohne «Optional»: Doublette, die Objekte gehören zum ersten Feldgerät.
        issue(line, "warning", `Feldgerät ${name} kommt doppelt vor (PR-01)`);
        existing.additionalHeaders.push({
          row: line,
          textIndividual: cell(data, "R"),
          systemPart: cell(data, "N"),
          apparatus: cell(data, "O"),
        });
        current = existing;
        continue;
      }
      const fromName = plantOfName(name, scheme);
      if (fromName === undefined && scheme.segments.includes("plant")) {
        issue(line, "error", `Feldgerät ${name} ohne Anlagecode im Namen (PR-06)`);
      }
      const draft: DeviceDraft = {
        additionalHeaders: [],
        device: {
          row: line,
          name,
          plant: fromName ?? plant,
          systemPart: cell(data, "N"),
          apparatus: cell(data, "O"),
          systemPartText: cell(data, "J"),
          apparatusText: cell(data, "K"),
          position: numberOrUndefined(cell(data, "P")) ?? 0,
          textIndividual: cell(data, "R"),
          responsibility: responsibilityOf(cell(data, "H")),
          bmk: optional(cell(data, "F")),
          specification: specificationOf(data),
          changedAt: dateOrUndefined(cell(data, "AU")),
          changedBy: optional(cell(data, "AV")),
        },
        objects: [],
      };
      if (draft.device.systemPart === "" || draft.device.apparatus === "") {
        issue(line, "error", `Feldgerät ${name}: Anlageteil oder Apparat fehlt`);
      }
      draft.objects.push(...(waiting.get(name) ?? []));
      waiting.delete(name);
      drafts.push(draft);
      byName.set(name, draft);
      current = draft;
      continue;
    }
    const deviceName = name.slice(0, suffix.start);
    // Steht das Feldgerät erst weiter unten, wartet das Objekt auf seine Zeile.
    const waitingFor =
      byName.has(deviceName) || !laterDevices.has(deviceName) ? undefined : deviceName;
    const owner = waitingFor === undefined ? (byName.get(deviceName) ?? current) : undefined;
    if (owner === undefined && waitingFor === undefined) {
      issue(line, "error", `Objekt ${name} ohne Feldgerät`);
      continue;
    }
    if (owner !== undefined && owner.device.name !== deviceName) {
      issue(line, "warning", `Objekt ${name} steht unter ${owner.device.name}`);
    }
    const remark = optional(cell(data, "AT"));
    const isUnit = remark !== undefined && isB5Unit(type, remark);
    const blankText = cell(data, "D") === "";
    const blankReference = cell(data, "AO") === "";
    const target = owner?.objects ?? waitingList(waiting, deviceName);
    target.push({
      row: line,
      objectName: name,
      description: cell(data, "C"),
      designation: {
        systemPartText: cell(data, "J"),
        apparatusText: cell(data, "K"),
        prefix: cell(data, "Q"),
      },
      type,
      address: Number(suffix.digits),
      textIndividual: cell(data, "R"),
      textFix: cell(data, "S"),
      blankState:
        blankText || blankReference ? { text: blankText, reference: blankReference } : undefined,
      stateText: stateTextOf(cell(data, "D")),
      stateTextReference: numberOrUndefined(cell(data, "AO")),
      notificationClass: numberOrUndefined(cell(data, "E")),
      bmk: optional(cell(data, "F")),
      gmsVisible: cell(data, "G").toLowerCase() !== "nein",
      responsibility: responsibilityOf(cell(data, "H")),
      refObject: optional(cell(data, "AM")),
      alarmDefinition: optional(cell(data, "AN")),
      hwPoints: hwPointsOf(data),
      unit: isUnit ? remark : undefined,
      remark: isUnit || remark === undefined ? undefined : data[columnIndex("AT")],
      size: optional(cell(data, "BA")),
      changedAt: dateOrUndefined(cell(data, "AU")),
      changedBy: optional(cell(data, "AV")),
    });
    for (const letters of ["B", "C", "D", "AN"]) {
      if (cell(data, letters) === NOT_AVAILABLE) {
        issue(line, "error", `#N/A in Spalte ${letters} bei ${name}`);
      }
    }
  }
  // FA-207: B2:C10 sind fest, D2 ff. sind Bemerkungen. Nur die freie Kopfzeile vor
  // der Objekttabelle kann eine zusätzliche, ausdrücklich beschriftete Angabe enthalten.
  const label = /^vlan(?:[ -]?id)?\s*:?$/i;
  const extra = at(11) ?? [];
  const labels = extra
    .slice(columnIndex("B"), columnIndex("J"))
    .flatMap((value, index) => (label.test(value.trim()) ? [columnIndex("B") + index] : []));
  for (let line = 2; line <= 10; line += 1) {
    if (label.test(cell(at(line), "B"))) {
      issue(
        line,
        "error",
        "VLAN überschreibt ein festes Kopffeld. Die B5-Kopfzeilen 2 bis 10 beibehalten.",
      );
    }
  }
  if (labels.length > 1) {
    issue(11, "error", "Mehrere VLAN-Angaben im Kopf. Nur eine VLAN-ID angeben.");
  }
  const [column] = labels;
  const vlan =
    labels.length === 1 && column !== undefined ? (extra[column + 1] ?? "").trim() : undefined;
  const instance = numberOrUndefined(head(5));
  return {
    controller: {
      sheet,
      gaDevice: head(2),
      cabinetNumber: head(3),
      deviceName: head(4),
      deviceInstance: instance,
      description: bpat(6, "Beschreibung"),
      location: bpat(7, "SPS-Einbauort"),
      ipAddress: bpat(8, "IP-Adresse"),
      subnetMask: bpat(9, "Subnetzmaske"),
      gateway: bpat(10, "Gateway"),
      vlan,
      iws,
      iwsRow: master ? 16 : 15,
      buildingGroup,
      firstPlant,
      plantNames,
      devices: drafts.map((draft) => ({
        ...draft.device,
        additionalHeaders: draft.additionalHeaders,
        // Ohne Anlagecode im Namen: zuerst die Anlage aus den Objektnamen, sonst die des Blocks.
        plant:
          plantOfName(draft.device.name, scheme) ??
          draft.objects.map((entry) => plantOfName(entry.objectName, scheme)).find(isDefined) ??
          draft.device.plant,
        objects: draft.objects.map((object) => withObjectDesignation(object, draft.device)),
      })),
    },
    issues,
    blockers,
  };
}
