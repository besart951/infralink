import type { B5Row, B5Sheet } from "@infralink/domain";
import { unzipSync, zipSync } from "fflate";
import writeXlsxFile from "write-excel-file/node";

type Cell =
  | null
  | string
  | number
  | { readonly type: DateConstructor; readonly value: Date; readonly format: string };

function cellOf(value: B5Row[number]): Cell {
  if (value === null || typeof value === "string" || typeof value === "number") {
    return value;
  }
  return { type: Date, value, format: "dd.mm.yyyy hh:mm" };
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
      columns: sheet.controller ? CONTROLLER_COLUMNS : undefined,
      stickyRowsCount: sheet.controller ? 18 : 1,
    })),
  ).toBuffer();
  if (!Buffer.isBuffer(buffer)) {
    throw new Error("Excel-Datei nicht erzeugt");
  }
  return withFixedTimestamps(buffer);
}

/** Fester Zeitstempel der ZIP-Einträge, damit derselbe Stand dieselbe Datei ergibt (Kapitel 6). */
const FIXED_TIME = new Date("2000-01-01T00:00:00Z");

/**
 * Die Bibliothek schreibt die aktuelle Uhrzeit in jeden ZIP-Eintrag. Neu packen mit festem Zeitstempel und
 * sortierten Einträgen macht die Datei byte-gleich.
 */
function withFixedTimestamps(file: Buffer): Buffer {
  const entries = unzipSync(new Uint8Array(file));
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
