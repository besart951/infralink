import { isInvalidRoomCode } from "./b4.ts";
import type { ObjectDataTemplate, PlantCodeRange, TemplateObject } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { BacnetObjectType, HwPoint, HwPointCounts, Responsibility } from "./values.ts";
import { BACNET_OBJECT_TYPES, HW_POINTS, isOneOf } from "./values.ts";

/**
 * Import einer B5-Mastervorlage (Pflichtenheft 6.3): «Definition AT Funktionen», B2, B3, B4 und
 * «Abgleich_Hierarchie B4». Zellen kommen als Text (zwischengespeicherte Werte der Formeln). Was sich nicht lesen
 * lässt, erscheint mit Blatt und Zeile im Prüfbericht.
 */

export type Table = ReadonlyArray<ReadonlyArray<string>>;

export type CatalogSheets = {
  readonly definition: Table;
  readonly stateTexts: Table;
  readonly notificationClasses: Table;
  readonly designations: Table;
  readonly hierarchy: Table;
};

/** Blätter der Mastervorlage V2.2.3; die Namen stehen hier, damit der Import sie gezielt sucht. */
export const CATALOG_SHEET_NAMES = {
  definition: "Definition AT Funktionen",
  stateTexts: "Beilage B2 | Zustandtexte",
  notificationClasses: "Beilage B3 | Meldeklassen",
  designations: "Beilage B4 | Bezeichnung",
  hierarchy: "Abgleich_Hierarchie B4",
} as const;

/** Vorlage mit Kategorie (Apparat aus B4, geklärt am 8.12.2026) und ihren Bausteinen. */
export type CatalogTemplate = ObjectDataTemplate & {
  readonly category: string;
  readonly systemPart: string;
  readonly apparatus: string;
  /** NN für frei wählbare Position, sonst fest, z. B. 01. */
  readonly position: string;
  /**
   * Name des Apparats, solange B3 ihn nicht kennt: nur bei einer Projektvorlage ohne Basis (neuer Apparat,
   * FA-411), dort ihr Titel. Katalogvorlagen nennen ihren Apparat über B3.
   */
  readonly apparatusName?: string;
};

export type StateTextEntry = { readonly reference: number; readonly text: string };
export type NotificationClassEntry = {
  readonly number: number;
  readonly name: string;
  readonly category: string;
};
export type Designation = { readonly code: string; readonly name: string };
export type CatalogCombination = {
  readonly plantCodeRange: PlantCodeRange;
  readonly systemPart: string;
  readonly apparatus: string;
};

export type ParsedCatalog = {
  readonly templates: ReadonlyArray<CatalogTemplate>;
  readonly stateTexts: ReadonlyArray<StateTextEntry>;
  readonly notificationClasses: ReadonlyArray<NotificationClassEntry>;
  readonly systemParts: ReadonlyArray<Designation>;
  readonly apparatus: ReadonlyArray<Designation>;
  readonly plantCodeRanges: ReadonlyArray<PlantCodeRange & { readonly name: string }>;
  readonly combinations: ReadonlyArray<CatalogCombination>;
  readonly issues: ReadonlyArray<CatalogIssue>;
};

export type CatalogIssue = {
  readonly sheet: string;
  readonly row: number;
  readonly message: string;
};

export type CatalogReadError = {
  readonly code: "SHEET_LAYOUT";
  readonly sheet: string;
  readonly expected: string;
};

/** Spaltenbuchstabe → Index, z. B. AL → 37. */
function column(letters: string): number {
  let index = 0;
  for (const letter of letters) {
    index = index * 26 + (letter.codePointAt(0) ?? 64) - 64;
  }
  return index - 1;
}

function cellOf(row: ReadonlyArray<string>, letters: string): string {
  return (row[column(letters)] ?? "").trim();
}

/** «-» und leere Zellen bedeuten «kein Wert» in der Mastervorlage. */
function value(text: string): string | undefined {
  return text === "" || text === "-" ? undefined : text;
}

function findRow(table: Table, letters: string, header: string): number {
  return table.findIndex((row) =>
    cellOf(row, letters).toLowerCase().startsWith(header.toLowerCase()),
  );
}

const ADDRESS = /^([A-Z]{2})(\d{2,3})$/;
/** Anlageteil und Apparat sind dreistellig; Räume und Zonen als R01/Z01 (Pflichtenheft 5). */
const PATTERN_PART = /^[A-Za-z0-9]{3}$/;

/**
 * Reine Einheit, z. B. °C, %, lux, m3/h, kWh (geklärt am 8.12.2026). Bereiche wie «0 - 100%» oder Sätze bleiben
 * Bemerkung, damit keine Information verloren geht.
 */
const UNIT =
  /^(?:°[CF]|%(?: ?rF)?|[kMmunµ]?(?:Wh?|VA?|A|Hz|J|Pa|bar|g|s|m[²³23]?|l|L|K|Ω|var|mol)(?:[·/](?:s|min|h|d|K|kg|m[²³23]?))?|hPa|lux|lx|ppm|ppb|min|h|d|rpm|[U1]\/min|dB|pH|°)$/;
const ANALOG: ReadonlySet<BacnetObjectType> = new Set(["AI", "AO", "AV"]);

export function isB5Unit(type: BacnetObjectType, text: string): boolean {
  return ANALOG.has(type) && UNIT.test(text.trim());
}

function count(text: string): number {
  const parsed = Number(text);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

function hwPoints(row: ReadonlyArray<string>): HwPointCounts {
  const letters: Readonly<Record<HwPoint, string>> = { DO: "AP", AO: "AQ", DI: "AR", AI: "AS" };
  const counts: Partial<Record<HwPoint, number>> = {};
  for (const point of HW_POINTS) {
    const amount = count(cellOf(row, letters[point]));
    if (amount > 0) {
      counts[point] = amount;
    }
  }
  return counts;
}

type TemplateDraft = {
  pattern: string;
  title: string;
  category: string;
  systemPart: string;
  apparatus: string;
  position: string;
  objects: Array<TemplateObject>;
  groups: number;
  groupLabel: string | undefined;
};

/** «Definition AT Funktionen»: Kopfzeile pro Vorlage, darunter ihre Objekte; weitere Kopfzeilen = optionale Gruppen. */
function readTemplates(
  table: Table,
  issues: Array<CatalogIssue>,
): Result<ReadonlyArray<CatalogTemplate>, CatalogReadError> {
  const sheet = CATALOG_SHEET_NAMES.definition;
  const header = findRow(table, "B", "BACnet Object Name");
  if (header < 0 || !cellOf(table[header] ?? [], "AL").startsWith("Adresse")) {
    return err({
      code: "SHEET_LAYOUT",
      sheet,
      expected: "Kopfzeile mit «BACnet Object Name» in B und «Adresse» in AL",
    });
  }
  const drafts = new Map<string, TemplateDraft>();
  for (const [offset, row] of table.slice(header + 1).entries()) {
    const line = header + offset + 2;
    const systemPart = cellOf(row, "N");
    const apparatus = cellOf(row, "O");
    const position = cellOf(row, "P");
    const address = cellOf(row, "AL");
    if (systemPart === "" && apparatus === "" && address === "") {
      continue;
    }
    if (
      !PATTERN_PART.test(systemPart) ||
      !PATTERN_PART.test(apparatus) ||
      !/^(NN|\d{2})$/.test(position)
    ) {
      issues.push({
        sheet,
        row: line,
        message: `Vorlage «${systemPart}${apparatus}${position}» ist nicht lesbar`,
      });
      continue;
    }
    const pattern = `${systemPart}${apparatus}${position}`;
    let draft = drafts.get(pattern);
    if (address === "") {
      // Kopfzeile: die erste beginnt die Vorlage, jede weitere eine Gruppe optionaler Objekte.
      if (draft === undefined) {
        const apparatusText = cellOf(row, "K");
        draft = {
          pattern,
          title: [cellOf(row, "J"), apparatusText].filter(Boolean).join(" "),
          category: apparatusText === "" ? apparatus : apparatusText,
          systemPart,
          apparatus,
          position,
          objects: [],
          groups: 0,
          groupLabel: undefined,
        };
        drafts.set(pattern, draft);
      }
      draft.groups += 1;
      draft.groupLabel = value(cellOf(row, "R"));
      continue;
    }
    if (draft === undefined) {
      issues.push({
        sheet,
        row: line,
        message: `Objekt ${address} steht vor der Kopfzeile seiner Vorlage ${pattern}`,
      });
      continue;
    }
    const match = ADDRESS.exec(address);
    const type = match?.[1];
    if (match?.[2] === undefined || type === undefined || !isOneOf(BACNET_OBJECT_TYPES, type)) {
      issues.push({
        sheet,
        row: line,
        message: `Adresse «${address}» in ${pattern} ist nicht lesbar`,
      });
      continue;
    }
    const responsibilityText = cellOf(row, "H");
    const responsibility: Responsibility = responsibilityText === "U" ? "U" : "P";
    const notification = Number(cellOf(row, "E"));
    const remarkText = value(cellOf(row, "AT"));
    const isUnit = remarkText !== undefined && isB5Unit(type, remarkText);
    const optional = draft.groups > 1;
    draft.objects.push({
      type,
      address: Number(match[2]),
      textFix: cellOf(row, "S"),
      ...optionalText("stateText", value(cellOf(row, "D").replace(/(?:;\s*-)+\s*;?\s*$/, ""))),
      ...optionalNumber("notificationClass", notification),
      ...optionalText("alarmDefinition", value(cellOf(row, "AN"))),
      ...optionalText("refObject", value(cellOf(row, "AM"))),
      hwPoints: hwPoints(row),
      ...optionalText("unit", isUnit ? remarkText : undefined),
      ...optionalText("remark", isUnit ? undefined : remarkText),
      gmsVisible: cellOf(row, "G").toLowerCase() !== "nein",
      optional,
      ...optionalText("optionalGroup", optional ? draft.groupLabel : undefined),
      responsibility,
    });
  }
  return ok(
    [...drafts.values()].map((draft) => ({
      pattern: draft.pattern,
      title: draft.title,
      version: 1,
      category: draft.category,
      systemPart: draft.systemPart,
      apparatus: draft.apparatus,
      position: draft.position,
      objects: draft.objects,
    })),
  );
}

/** Ein Feld nur setzen, wenn es einen Wert hat (keine leeren Strings in den Vorlagen). */
function optionalText<K extends string>(
  key: K,
  text: string | undefined,
): Partial<Record<K, string>> {
  const result: Partial<Record<K, string>> = {};
  if (text !== undefined && text !== "") {
    result[key] = text;
  }
  return result;
}

function optionalNumber<K extends string>(key: K, number: number): Partial<Record<K, number>> {
  const result: Partial<Record<K, number>> = {};
  if (Number.isInteger(number) && number > 0) {
    result[key] = number;
  }
  return result;
}

/** B2: Ref. Nummer in B, Zusammenfassung in S, z. B. 1001 «Aus; Stufe 1». */
export function readStateTexts(
  table: Table,
  issues: Array<CatalogIssue>,
): Result<ReadonlyArray<StateTextEntry>, CatalogReadError> {
  const sheet = CATALOG_SHEET_NAMES.stateTexts;
  const header = findRow(table, "B", "Ref. Nummer");
  if (header < 0) {
    return err({ code: "SHEET_LAYOUT", sheet, expected: "Kopfzeile mit «Ref. Nummer» in B" });
  }
  const entries: Array<StateTextEntry> = [];
  for (const [offset, row] of table.slice(header + 1).entries()) {
    const reference = Number(cellOf(row, "B"));
    if (!Number.isInteger(reference) || cellOf(row, "B") === "") {
      continue;
    }
    // Zustände [1]–[16] in C–R; die Zusammenfassung in S ist in der Vorlage teils gekürzt.
    const states = [
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
      "J",
      "K",
      "L",
      "M",
      "N",
      "O",
      "P",
      "Q",
      "R",
    ].map((letters) => cellOf(row, letters) || "-");
    // Nur Endpositionen entfernen. Ein fehlender Zwischenzustand darf die Folge nicht verschieben.
    while (states.at(-1) === "-") {
      states.pop();
    }
    const text = states.length > 0 ? states.join("; ") : undefined;
    if (text === undefined) {
      // «-; -; …» steht für Objekte ohne Zustandstext; als Eintrag ohne Text braucht es ihn nicht.
      continue;
    }
    if (entries.some((entry) => entry.reference === reference)) {
      issues.push({
        sheet,
        row: header + offset + 2,
        message: `Ref. Nummer ${reference} kommt doppelt vor`,
      });
      continue;
    }
    entries.push({ reference, text });
  }
  return ok(entries);
}

/** B3: Meldeklasse in C, interne Bezeichnung in E, Ereigniskategorie in B (gilt bis zur nächsten). */
function readNotificationClasses(
  table: Table,
  issues: Array<CatalogIssue>,
): Result<ReadonlyArray<NotificationClassEntry>, CatalogReadError> {
  const sheet = CATALOG_SHEET_NAMES.notificationClasses;
  const header = table.findIndex((row) => cellOf(row, "C") === "NC");
  if (header < 0) {
    return err({ code: "SHEET_LAYOUT", sheet, expected: "Zeile mit «NC» in C" });
  }
  const entries: Array<NotificationClassEntry> = [];
  let category = "";
  for (const [offset, row] of table.slice(header + 1).entries()) {
    // Umbrüche aus Excel: «Personen-⏎alarme» → «Personenalarme», «Störungen ⏎Prio. 2» → «Störungen Prio. 2».
    const label = cellOf(row, "B")
      .replaceAll(/-\s*\n\s*/g, "")
      .replaceAll(/\s*\n\s*/g, " ")
      .trim();
    if (label !== "") {
      category = label;
    }
    const number = Number(cellOf(row, "C"));
    if (cellOf(row, "C") === "" || !Number.isInteger(number) || number < 0 || number > 255) {
      continue;
    }
    if (entries.some((entry) => entry.number === number)) {
      issues.push({
        sheet,
        row: header + offset + 2,
        message: `Meldeklasse ${number} kommt doppelt vor`,
      });
      continue;
    }
    const name = cellOf(row, "E").split("\n")[0]?.trim() ?? "";
    entries.push({ number, name: name === "" ? `NC ${number}` : name, category });
  }
  return ok(entries);
}

/** B4 Bezeichnung: Anlageteile in B/C, Apparate in E/F. */
function readDesignations(
  table: Table,
  issues: Array<CatalogIssue>,
): Result<
  {
    readonly systemParts: ReadonlyArray<Designation>;
    readonly apparatus: ReadonlyArray<Designation>;
  },
  CatalogReadError
> {
  const sheet = CATALOG_SHEET_NAMES.designations;
  const header = findRow(table, "B", "Abk.");
  if (header < 0) {
    return err({ code: "SHEET_LAYOUT", sheet, expected: "Kopfzeile mit «Abk.» in B" });
  }
  const collect = (codeLetters: string, nameLetters: string): ReadonlyArray<Designation> => {
    const seen = new Map<string, Designation>();
    for (const [offset, row] of table.slice(header + 1).entries()) {
      // Räume und Zonen wie in den Kombinationen als R01/Z01 (Mastervorlage: RNN/ZNN).
      const code = cellOf(row, codeLetters).replace(/^([RZ])NN$/, "$101");
      if (code === "") {
        continue;
      }
      if (codeLetters === "B" && isInvalidRoomCode(code)) {
        issues.push({
          sheet,
          row: header + offset + 2,
          message: `Kürzel «${code}» ausserhalb von R01–R99 oder Z01–Z99 (PR-06)`,
        });
        continue;
      }
      if (!/^[A-Za-z0-9]{1,3}$/.test(code)) {
        issues.push({
          sheet,
          row: header + offset + 2,
          message: `Abkürzung «${code}» ist nicht lesbar`,
        });
        continue;
      }
      if (!seen.has(code)) {
        seen.set(code, { code, name: cellOf(row, nameLetters) || code });
      }
    }
    return [...seen.values()];
  };
  return ok({ systemParts: collect("B", "C"), apparatus: collect("E", "F") });
}

/** «Abgleich_Hierarchie B4»: Bereichszeilen «1111-1399» mit Namen, darunter Kombinationen (C = Anlageteil, F = Apparat). */
export function readB4Hierarchy(
  table: Table,
  issues: Array<CatalogIssue>,
): Result<
  {
    readonly ranges: ReadonlyArray<PlantCodeRange & { readonly name: string }>;
    readonly combinations: ReadonlyArray<CatalogCombination>;
  },
  CatalogReadError
> {
  const sheet = CATALOG_SHEET_NAMES.hierarchy;
  const ranges: Array<PlantCodeRange & { readonly name: string }> = [];
  const combinations: Array<CatalogCombination> = [];
  let current: PlantCodeRange | undefined;
  let skipping = false;
  for (const [index, row] of table.entries()) {
    const first = cellOf(row, "B");
    const range = /^(\d{4})\s*-\s*(\d{4})$/.exec(first);
    if (range?.[1] !== undefined && range[2] !== undefined) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from > to) {
        // Tippfehler in der Vorlage (V2.2.3: «1951-1859»): Bereich und seine Kombinationen auslassen, nicht raten.
        issues.push({
          sheet,
          row: index + 1,
          message: `Bereich ${first}: Anfang grösser als Ende; Bereich und seine Kombinationen übersprungen`,
        });
        current = undefined;
        skipping = true;
        continue;
      }
      current = { from, to };
      skipping = false;
      // Zeilen mit Bereich in B und Anlageteil in C sind zugleich Kombinationen (z. B. «5711-5799 | Anl | … | Alg»).
      const isCombination = cellOf(row, "C") !== "" && cellOf(row, "F") !== "";
      if (!ranges.some((entry) => entry.from === from && entry.to === to)) {
        ranges.push({ ...current, name: isCombination ? first : cellOf(row, "D") || first });
      }
      if (!isCombination) {
        continue;
      }
    }
    // Räume und Zonen: die Mastervorlage schreibt «RNN»/«ZNN», fertige Listen «R01»/«Z01»; InfraLink führt R01/Z01.
    const systemPart = cellOf(row, "C").replace(/^([RZ])NN$/, "$101");
    const apparatus = cellOf(row, "F");
    if (
      skipping ||
      !(/^\d{4}$/.test(first) || range !== null) ||
      systemPart === "" ||
      apparatus === ""
    ) {
      continue;
    }
    if (current === undefined) {
      issues.push({
        sheet,
        row: index + 1,
        message: `Kombination ${systemPart}${apparatus} ohne Anlageart-Bereich`,
      });
      continue;
    }
    if (isInvalidRoomCode(systemPart)) {
      issues.push({
        sheet,
        row: index + 1,
        message: `Kürzel «${systemPart}» ausserhalb von R01–R99 oder Z01–Z99 (PR-06)`,
      });
      continue;
    }
    if (!/^[A-Za-z0-9]{3}$/.test(systemPart) || !/^[A-Za-z0-9]{3}$/.test(apparatus)) {
      issues.push({
        sheet,
        row: index + 1,
        message: `Kombination «${systemPart}${apparatus}» ist nicht lesbar`,
      });
      continue;
    }
    const range0 = current;
    if (
      !combinations.some(
        (entry) =>
          entry.plantCodeRange.from === range0.from &&
          entry.plantCodeRange.to === range0.to &&
          entry.systemPart === systemPart &&
          entry.apparatus === apparatus,
      )
    ) {
      combinations.push({ plantCodeRange: range0, systemPart, apparatus });
    }
  }
  if (ranges.length === 0) {
    return err({ code: "SHEET_LAYOUT", sheet, expected: "Bereichszeilen wie «1111-1399» in B" });
  }
  return ok({ ranges, combinations });
}

/** Liest alle fünf Blätter; ein unbekanntes Layout ist ein Fehler, einzelne unlesbare Zeilen sind Befunde. */
export function parseCatalog(sheets: CatalogSheets): Result<ParsedCatalog, CatalogReadError> {
  const issues: Array<CatalogIssue> = [];
  const templates = readTemplates(sheets.definition, issues);
  if (!templates.ok) {
    return templates;
  }
  const stateTexts = readStateTexts(sheets.stateTexts, issues);
  if (!stateTexts.ok) {
    return stateTexts;
  }
  const notificationClasses = readNotificationClasses(sheets.notificationClasses, issues);
  if (!notificationClasses.ok) {
    return notificationClasses;
  }
  const designations = readDesignations(sheets.designations, issues);
  if (!designations.ok) {
    return designations;
  }
  const hierarchy = readB4Hierarchy(sheets.hierarchy, issues);
  if (!hierarchy.ok) {
    return hierarchy;
  }
  return ok({
    templates: templates.value,
    stateTexts: stateTexts.value,
    notificationClasses: notificationClasses.value,
    systemParts: designations.value.systemParts,
    apparatus: designations.value.apparatus,
    plantCodeRanges: hierarchy.value.ranges,
    combinations: hierarchy.value.combinations,
    issues,
  });
}
