import type { ExportSheet } from "../../exports/tabular.ts";
import { LocalSheets } from "../engineering/LocalSheets.tsx";
const display = new Intl.NumberFormat("de-CH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** Excel erhält weiterhin echte Zahlen. Die Bildschirmansicht zeigt die Rappen auch bei glatten Beträgen. */
export function CostSheets({ sheets, initial }: { sheets: Array<ExportSheet>; initial?: string }) {
  return (
    <LocalSheets
      initial={initial}
      sheets={sheets.map((s) => {
        const amounts = s.columns.map((title) => title.includes("CHF"));
        return {
          ...s,
          rows: s.rows.map((row) =>
            row.map((cell, i) =>
              amounts[i]
                ? typeof cell === "number"
                  ? display.format(cell)
                  : (cell ?? "Offen")
                : cell,
            ),
          ),
        };
      })}
    />
  );
}
