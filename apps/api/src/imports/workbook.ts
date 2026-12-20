import type { B5Row, Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import readXlsxFile, { readSheet } from "read-excel-file/node";

export type WorkbookError =
  | { readonly code: "SHEET_MISSING"; readonly sheet: string }
  | { readonly code: "NOT_A_WORKBOOK" };

function cellText(value: string | number | boolean | Date | null): string {
  if (value === null) {
    return "";
  }
  switch (typeof value) {
    case "string":
      return value;
    case "number":
    case "boolean":
      return String(value);
    default:
      // Datumszellen: nur das Datum, ohne Zeitzone.
      return value.toISOString().slice(0, 10);
  }
}

function errorName(error: unknown): string {
  return typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
    ? error.name
    : "";
}

/**
 * Liest ein Blatt einer .xlsx- oder .xlsm-Datei als Text. Zahlen bleiben, wie sie in der Zelle stehen
 * (z. B. «2281111»), damit Nummern nicht zu Gleitkommazahlen werden.
 */
export async function readWorkbookSheet(
  file: Buffer,
  sheet: string,
): Promise<Result<ReadonlyArray<ReadonlyArray<string>>, WorkbookError>> {
  try {
    const rows = await readSheet<string>(file, sheet, {
      parseNumber: (value) => value,
      trim: true,
    });
    return ok(rows.map((row) => row.map(cellText)));
  } catch (error: unknown) {
    // Die Bibliothek meldet Formatfehler als Exceptions; hier werden sie zu erwartbaren Fehlern.
    return errorName(error) === "SheetNotFoundError"
      ? err({ code: "SHEET_MISSING", sheet })
      : err({ code: "NOT_A_WORKBOOK" });
  }
}

/**
 * Liest mehrere Blätter auf einmal, z. B. die fünf Blätter einer B5-Mastervorlage (Pflichtenheft 6.3). Fehlt eines,
 * nennt der Fehler das erste fehlende.
 */
export async function readWorkbookSheets(
  file: Buffer,
  names: ReadonlyArray<string>,
): Promise<Result<ReadonlyMap<string, ReadonlyArray<ReadonlyArray<string>>>, WorkbookError>> {
  let sheets: ReadonlyArray<{
    readonly sheet: string;
    readonly data: ReadonlyArray<ReadonlyArray<string | number | boolean | Date | null>>;
  }>;
  try {
    if (!safeToUnpack(file)) {
      return err({ code: "NOT_A_WORKBOOK" });
    }
    sheets = await readXlsxFile<string>(file, { parseNumber: (value) => value, trim: true });
  } catch {
    return err({ code: "NOT_A_WORKBOOK" });
  }
  const result = new Map<string, ReadonlyArray<ReadonlyArray<string>>>();
  for (const name of names) {
    const found = sheets.find((sheet) => sheet.sheet.trim() === name.trim());
    if (found === undefined) {
      return err({ code: "SHEET_MISSING", sheet: name });
    }
    result.set(
      name,
      found.data.map((row) => row.map(cellText)),
    );
  }
  return ok(result);
}

/** Höchstens so viele Bytes entpackt: eine Objektliste mit 20'000 Objekten braucht weit weniger. */
const MAX_UNPACKED = 400 * 1024 * 1024;

/**
 * Summe der entpackten Grössen laut zentralem Verzeichnis der ZIP-Datei, bevor sie entpackt wird (Schutz vor
 * ZIP-Bomben). `undefined` bei unlesbarem Verzeichnis oder ZIP64, das eine Objektliste nie braucht.
 */
function unpackedSize(file: Buffer): number | undefined {
  const end = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > file.length) {
    return undefined;
  }
  const entries = file.readUInt16LE(end + 10);
  let offset = file.readUInt32LE(end + 16);
  let total = 0;
  for (let index = 0; index < entries; index += 1) {
    if (offset + 46 > file.length || file.readUInt32LE(offset) !== 0x02_01_4b_50) {
      return undefined;
    }
    const size = file.readUInt32LE(offset + 24);
    if (size === 0xff_ff_ff_ff) {
      return undefined;
    }
    total += size;
    offset +=
      46 +
      file.readUInt16LE(offset + 28) +
      file.readUInt16LE(offset + 30) +
      file.readUInt16LE(offset + 32);
  }
  return total;
}

function safeToUnpack(file: Buffer): boolean {
  const size = unpackedSize(file);
  return size !== undefined && size <= MAX_UNPACKED;
}

const ZURICH = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Zurich",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Abstand der Zürcher Zeit zu UTC in Millisekunden zum Zeitpunkt `instant`. */
function zurichOffset(instant: number): number {
  const parts = new Map(
    ZURICH.formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]),
  );
  const wall = Date.UTC(
    parts.get("year") ?? 1970,
    (parts.get("month") ?? 1) - 1,
    parts.get("day") ?? 1,
    parts.get("hour") ?? 0,
    parts.get("minute") ?? 0,
    parts.get("second") ?? 0,
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * Excel speichert die Wanduhrzeit ohne Zeitzone; die Bibliothek liefert sie als UTC. Die B5-Dateien entstehen in
 * Zürich, also ist es Zürcher Zeit: zurückrechnen auf den Zeitpunkt, wie es der Export umgekehrt tut (T-03).
 * Die Stunde 02:00–02:59 am Tag der Umstellung auf Winterzeit gibt es zweimal; die Datei sagt nicht, welche
 * gemeint ist. Sie gilt als Winterzeit.
 */
export function fromSwissWallClock(wall: Date): Date {
  // Excel speichert Tage als Gleitkommazahl: 10:10 kommt als 10:09:59.999 an. Auf die Sekunde runden.
  const rounded = Math.round(wall.getTime() / 1000) * 1000;
  const guess = rounded - zurichOffset(rounded);
  return new Date(rounded - zurichOffset(guess));
}

type NumericCell = { readonly numeric: string };
type FileCell = string | NumericCell | boolean | Date | null;
/** Datumszellen als ISO-Text des Zeitpunkts in Zürich (z. B. AU im B5, ADR 0005). */
function cellTextWithTime(value: FileCell): string {
  if (typeof value === "object" && value !== null && "numeric" in value) {
    return value.numeric;
  }
  return typeof value === "object" && value !== null
    ? fromSwissWallClock(value).toISOString()
    : cellText(value);
}

/** Zahlen bleiben bis zum fachlichen Einlesen als Originaltext verfügbar. Nur die Herkunft braucht den Zelltyp. */
function typedCell(value: FileCell) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if ("numeric" in value) {
    return Number(value.numeric);
  }
  return fromSwissWallClock(value);
}
export type InputSheets = ReadonlyArray<{
  readonly name: string;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
  readonly sourceRow: (line: number) => B5Row;
}>;

/** Alle Blätter, deren Name mit `prefix` beginnt, z. B. «Projekt Controller» einer B5-Datei (6.2). */
export async function readSheetsStartingWith(
  file: Buffer,
  prefix: string,
  include: ReadonlyArray<string> = [],
): Promise<Result<InputSheets, WorkbookError>> {
  if (!safeToUnpack(file)) {
    return err({ code: "NOT_A_WORKBOOK" });
  }
  try {
    // B5 trimmt je Feld. Freitext in AT behält auch Rand-Leerzeichen.
    const sheets = await readXlsxFile<NumericCell>(file, {
      parseNumber: (numeric) => ({ numeric }),
      trim: false,
    });
    return ok(
      sheets
        .filter(
          (sheet) => sheet.sheet.trim().startsWith(prefix) || include.includes(sheet.sheet.trim()),
        )
        .map((sheet) => ({
          name: sheet.sheet.trim(),
          rows: sheet.data.map((row) => row.map(cellTextWithTime)),
          sourceRow: (line: number) => (sheet.data[line - 1] ?? []).map(typedCell),
        })),
    );
  } catch {
    return err({ code: "NOT_A_WORKBOOK" });
  }
}
