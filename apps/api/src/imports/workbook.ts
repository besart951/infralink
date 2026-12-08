import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { readSheet } from "read-excel-file/node";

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
