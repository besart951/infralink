import type { Result } from "@infralink/domain";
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

/** Zelle als Text; Datumszellen mit Uhrzeit als ISO-Text (z. B. AU im B5, ADR 0005). */
function cellTextWithTime(value: string | number | boolean | Date | null): string {
  return typeof value === "object" && value !== null ? value.toISOString() : cellText(value);
}

/** Alle Blätter, deren Name mit `prefix` beginnt, z. B. «Projekt Controller» einer B5-Datei (6.2). */
export async function readSheetsStartingWith(
  file: Buffer,
  prefix: string,
): Promise<
  Result<
    ReadonlyArray<{ readonly name: string; readonly rows: ReadonlyArray<ReadonlyArray<string>> }>,
    WorkbookError
  >
> {
  try {
    const sheets = await readXlsxFile<string>(file, { parseNumber: (value) => value, trim: true });
    return ok(
      sheets
        .filter((sheet) => sheet.sheet.trim().startsWith(prefix))
        .map((sheet) => ({
          name: sheet.sheet.trim(),
          rows: sheet.data.map((row) => row.map(cellTextWithTime)),
        })),
    );
  } catch {
    return err({ code: "NOT_A_WORKBOOK" });
  }
}
