import { articleName } from "@infralink/domain";
import type { MaterialTotal } from "@infralink/domain";
import type { ExportSheet } from "../../exports/tabular.ts";
export function materialDraftSheet(totals: Array<MaterialTotal>): ExportSheet {
  return {
    name: "Material",
    columns: ["Artikel", "Einheit", "Geschätzt", "Bestätigt", "Manuell"],
    rows: totals.map((t) => [
      articleName(t.article),
      t.article.definition.unit,
      t.estimated / 1000,
      t.confirmed / 1000,
      t.manual / 1000,
    ]),
  };
}
