import writeXlsxFile from "write-excel-file/browser";
import type { Row } from "write-excel-file/browser";
type Cell = string | number | null;
export type ExportSheet = { name: string; columns: Array<string>; rows: Array<Array<Cell>> };

/** Nur Text und Zahlen. Fremdwerte werden nie als Formeln eingebettet. */
export function tabularWorkbook(sheets: ReadonlyArray<ExportSheet>) {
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
