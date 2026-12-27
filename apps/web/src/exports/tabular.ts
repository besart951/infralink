import { csvCell } from "@infralink/domain";
import { strFromU8, strToU8, zipSync, unzipSync } from "fflate";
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

const stamp = new Date(2000, 0, 1);
export function csvBundle(sheets: ReadonlyArray<ExportSheet>) {
  const entries = sheets.map(({ name, columns, rows }) => {
    const content = [columns, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
    return [name + ".csv", strToU8("\uFEFF" + content + "\r\n")] as const;
  });
  return zipSync(Object.fromEntries(entries), { mtime: stamp });
}
/** Die ZIP-Zeit darf bei einer wiederholten Übergabe keine neuen Dateiunterschiede erzeugen. */
export async function stableWorkbook(sheets: ReadonlyArray<ExportSheet>) {
  const blob = await tabularWorkbook(sheets);
  const parts = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  // Die Browserbibliothek erzeugt Zellenformate ohne den integrierten Normalstil.
  const key = "xl/styles.xml";
  const styles = parts[key];
  if (styles) {
    const xml = strFromU8(styles);
    if (!xml.includes("<cellStyleXfs") && !xml.includes("<cellStyles")) {
      parts[key] = strToU8(
        xml
          .replace(
            "<cellXfs",
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs',
          )
          .replace(
            "</cellXfs>",
            '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
          ),
      );
    }
  }
  return zipSync(parts, { mtime: stamp });
}
