import { withExcelNormalStyle } from "@infralink/domain";
import type { B5Row, B5Sheet } from "@infralink/domain";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import writeXlsxFile from "write-excel-file/node";

type Cell =
  | null
  | string
  | number
  | { readonly type: BooleanConstructor; readonly value: boolean }
  | { readonly type: DateConstructor; readonly value: Date; readonly format: string };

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

/**
 * Excel kennt keine Zeitzonen und speichert die Wanduhrzeit. Die Bibliothek schreibt die UTC-Zeit; deshalb wird
 * der Zeitpunkt auf die Schweizer Wanduhrzeit verschoben, damit AU die Zeit zeigt, die in Zürich galt.
 */
function swissWallClock(date: Date): Date {
  const parts = new Map(ZURICH.formatToParts(date).map((part) => [part.type, Number(part.value)]));
  return new Date(
    Date.UTC(
      parts.get("year") ?? 1970,
      (parts.get("month") ?? 1) - 1,
      parts.get("day") ?? 1,
      parts.get("hour") ?? 0,
      parts.get("minute") ?? 0,
      parts.get("second") ?? 0,
    ),
  );
}

function cellOf(value: B5Row[number]): Cell {
  if (value === null || typeof value === "string" || typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return { type: Boolean, value };
  }
  return { type: Date, value: swissWallClock(value), format: "dd.mm.yyyy hh:mm" };
}

/** Spaltenbreiten der Controller-Blätter wie in der Vorlage, grob in Zeichen. */
const CONTROLLER_COLUMNS = [
  { width: 2 },
  { width: 44 },
  { width: 60 },
  { width: 24 },
  ...Array.from({ length: 56 }, () => ({ width: 10 })),
];

/**
 * Excel-Datei aus Blättern (ADR 0005): Werte statt Formeln, damit die Datei ohne Neuberechnung stimmt. Dieselben
 * Blätter ergeben dieselbe Datei.
 */
export async function writeWorkbook(
  sheets: ReadonlyArray<B5Sheet & { readonly controller: boolean }>,
): Promise<Buffer> {
  const buffer: unknown = await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheet.name,
      data: sheet.rows.map((row) => row.map(cellOf)),
      columns: sheet.controller
        ? CONTROLLER_COLUMNS
        : sheet.name === "Quellzeilen"
          ? [{ width: 22 }, ...CONTROLLER_COLUMNS.slice(1)]
          : sheet.name === "Referenzausgabe"
            ? [16, 16, 34, 48, 30, 22, 48].map((width) => ({ width }))
            : undefined,
      stickyRowsCount: sheet.controller ? 18 : 1,
    })),
  ).toBuffer();
  if (!Buffer.isBuffer(buffer)) {
    throw new Error("Excel-Datei nicht erzeugt");
  }
  return finalizeWorkbook(buffer);
}

/** Fester Zeitstempel der ZIP-Einträge, damit derselbe Stand dieselbe Datei ergibt (Kapitel 6). */
// fflate rechnet mit lokaler Zeit; so ist der Eintrag auf jedem Server 01.01.2000 00:00.
const FIXED_TIME = new Date(2000, 0, 1);

/**
 * Die Bibliothek schreibt die aktuelle Uhrzeit in jeden ZIP-Eintrag. Neu packen mit festem Zeitstempel und
 * sortierten Einträgen macht die Datei byte-gleich.
 */
function finalizeWorkbook(file: Buffer): Buffer {
  const entries = unzipSync(new Uint8Array(file));
  const styles = entries["xl/styles.xml"];
  if (styles) {
    entries["xl/styles.xml"] = strToU8(withExcelNormalStyle(strFromU8(styles)));
  }
  const sorted = Object.fromEntries(
    Object.keys(entries)
      .toSorted((left, right) =>
        left === "[Content_Types].xml"
          ? -1
          : right === "[Content_Types].xml"
            ? 1
            : left < right
              ? -1
              : 1,
      )
      .map((name) => [name, entries[name] ?? new Uint8Array()]),
  );
  return Buffer.from(zipSync(sorted, { mtime: FIXED_TIME, level: 6 }));
}
