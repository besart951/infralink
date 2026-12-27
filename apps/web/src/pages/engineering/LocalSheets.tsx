import { useState } from "react";
import type { ExportSheet } from "../../exports/tabular.ts";
import type { SheetSelection } from "./SheetView.tsx";
import { SheetView } from "./SheetView.tsx";
/** Bereits geladene Ausgaben ohne erneuten Abruf seitenweise anzeigen. */
export function LocalSheets({
  sheets,
  initial = "",
}: {
  sheets: Array<ExportSheet>;
  initial?: string;
}) {
  const [selection, browse] = useState<SheetSelection>({ tab: initial, q: "", offset: 0 });
  const active = sheets.find((s) => s.name === selection.tab) ?? sheets[0];
  const term = selection.q.trim().toLowerCase();
  const list = sheets.map((s) => {
    const rows =
      s === active && term
        ? s.rows.filter((row) =>
            row.some((cell) =>
              String(cell ?? "")
                .toLowerCase()
                .includes(term),
            ),
          )
        : s.rows;
    const offset = selection.offset < rows.length ? selection.offset : 0;
    return {
      name: s.name,
      columns: s.columns,
      rows:
        s !== active
          ? []
          : rows.slice(offset, offset + 40).map((values, i) => ({
              id: String(offset + i),
              label: String(values[0] ?? ""),
              values,
            })),
      offset,
      matches: rows.length,
      count: s.rows.length,
    };
  });
  return <SheetView sheets={list} selection={selection} browse={browse} waiting={false} />;
}
