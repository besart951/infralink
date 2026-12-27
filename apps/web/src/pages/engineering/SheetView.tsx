import { useId } from "react";
import { Button, Field, SearchInput } from "../../design-system/index.ts";
import type { HandoverSheet } from "@infralink/domain";
const pageSize = 40;
type Sheet = HandoverSheet & { count: number; matches: number; offset: number };
export type SheetSelection = { q: string; tab: string; offset: number };
type Props = {
  sheets: ReadonlyArray<Sheet>;
  selection: SheetSelection;
  browse: (value: SheetSelection) => void;
  waiting: boolean;
};
export function SheetView({ sheets, selection, browse, waiting }: Props) {
  const title = useId();
  const sheet = sheets.find((s) => s.name === selection.tab) ?? sheets[0];
  if (!sheet) {
    return null;
  }
  const { rows, offset: start, matches } = sheet;
  const term = selection.q;
  const current = Math.floor(start / pageSize),
    max = Math.max(0, Math.ceil(matches / pageSize) - 1);
  const show = (page: number) => browse({ ...selection, offset: page * pageSize });
  return (
    <div className="app-eng-stack" aria-busy={waiting}>
      <div className="app-eng-fields app-eng-sheet-pick">
        <Field
          label="Tabellenblatt"
          value={sheet.name}
          onChange={(e) => browse({ tab: e.target.value, q: "", offset: 0 })}
          options={sheets.map((s) => ({ value: s.name, label: s.name + " · " + s.count }))}
        />
      </div>
      <div className="app-eng-heading">
        <SearchInput
          label="Im Blatt suchen"
          placeholder="Im Blatt suchen"
          value={term}
          maxLength={160}
          onChange={(e) => browse({ ...selection, q: e.target.value, offset: 0 })}
        />
        <div className="app-eng-actions">
          <span id={title} role="status">
            {sheet.name} ·{" "}
            {waiting
              ? "Wird geladen …"
              : matches
                ? start + 1 + "–" + Math.min(start + pageSize, matches) + " von " + matches
                : "Keine Einträge"}
          </span>
          {max > 0 ? (
            <>
              <Button disabled={waiting || !current} onClick={() => show(current - 1)}>
                Zurück
              </Button>
              <Button disabled={waiting || current >= max} onClick={() => show(current + 1)}>
                Weiter
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {waiting && !rows.length ? (
        <p role="status">Zeilen werden geladen …</p>
      ) : rows.length ? (
        <div
          className="app-table-scroll app-eng-sheet"
          role="region"
          aria-labelledby={title}
          tabIndex={0}
          key={current}
        >
          <table className="il-table app-table" aria-label={sheet.name}>
            <thead>
              <tr>
                {sheet.columns.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  {row.values.map((v, i) =>
                    i === 0 ? (
                      <th scope="row" key={sheet.columns[i]}>
                        {v ?? "Offen"}
                      </th>
                    ) : (
                      <td
                        data-column={sheet.columns[i]}
                        key={sheet.columns[i]}
                        data-empty={v === null}
                      >
                        {v ?? "Offen"}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {term
            ? "Keine Treffer. Suchbegriff kürzen oder löschen."
            : "Dieses Blatt enthält keine Einträge."}
        </p>
      )}
    </div>
  );
}
