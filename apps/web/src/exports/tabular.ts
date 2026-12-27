import { csvCell, withExcelNormalStyle } from "@infralink/domain";
import { strFromU8, strToU8, zipSync, unzipSync } from "fflate";
import writeXlsxFile from "write-excel-file/browser";
import type { Row } from "write-excel-file/browser";
type Cell = string | number | null;
export type ExportSheet = { name: string; columns: Array<string>; rows: Array<Array<Cell>> };

/** Nur Text und Zahlen. Fremdwerte werden nie als Formeln eingebettet. */
function tableBlob(sheets: ReadonlyArray<ExportSheet>) {
  return writeXlsxFile(
    sheets.map(({ name, columns, rows }) => {
      const heading: Row = columns.map((value) => ({
        value,
        fontWeight: "bold",
        bottomBorderStyle: "thin",
      }));
      const widths = columns.map((title, i) => ({
        width: Math.max(
          12,
          Math.min(
            65,
            rows.reduce(
              (length, row) => Math.max(length, String(row[i] ?? "").length),
              title.length,
            ) + 3,
          ),
        ),
      }));
      return {
        sheet: name,
        data: [heading, ...rows],
        columns: widths,
        stickyRowsCount: 1,
        stickyColumnsCount: 1,
      };
    }),
  ).toBlob();
}

const stamp = new Date(2000, 0, 1);
export function csvBundle(sheets: ReadonlyArray<ExportSheet>) {
  const entries = sheets.map(({ name, columns, rows }) => {
    const content = [columns, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
    return [name + ".csv", strToU8("\uFEFF" + content + "\r\n")] as const;
  });
  return zipSync(Object.fromEntries(entries), { mtime: stamp });
}

/** Gleicher Inhalt und feste ZIP-Zeit für wiederholte Ausgaben derselben Übergabe. */
async function workbookBytes(blob: Blob) {
  const parts = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const styles = parts["xl/styles.xml"];
  if (styles) {
    parts["xl/styles.xml"] = strToU8(withExcelNormalStyle(strFromU8(styles)));
  }
  return zipSync(parts, { mtime: stamp });
}

export async function normalizeExcelWorkbook(blob: Blob) {
  const bytes = await workbookBytes(blob);
  return new Blob([new Uint8Array(bytes)], { type: blob.type });
}

export async function tabularWorkbook(sheets: ReadonlyArray<ExportSheet>) {
  return normalizeExcelWorkbook(await tableBlob(sheets));
}

export async function stableWorkbook(sheets: ReadonlyArray<ExportSheet>) {
  return workbookBytes(await tableBlob(sheets));
}
