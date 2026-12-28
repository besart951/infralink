import { useState } from "react";
import { instanceTargets } from "@infralink/domain";
import type { InstanceChoice } from "@infralink/domain";
import type { InstancePreview } from "../../api/instance-queries.ts";
import { Button, Chip, Field, SearchInput } from "../../design-system/index.ts";
import { useTablePage } from "../../shell/use-table-page.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";

type Row = InstancePreview["rows"][number];
const stateLabels = {
  exact: "Eindeutig",
  confirmed: "Bereits bestätigt",
  changed: "Nummer oder Beleg prüfen",
  unmatched: "Name unbekannt",
  foreign: "Fremde SPS",
  duplicate: "Doppelte Angabe",
  "wrong-type": "Anderer Objekttyp",
  occupied: "Nummer belegt",
} satisfies Record<Row["state"], string>;
type ApplyProps = { readonly busy: boolean; readonly onApply: (choice: InstanceChoice) => void };
type PreviewProps = ApplyProps & { readonly preview: InstancePreview };
const groups = ["Alle", "Eindeutig", "Offen", "Bestätigt"] as const;
function group(row: Row) {
  switch (row.state) {
    case "exact":
      return "Eindeutig";
    case "confirmed":
      return "Bestätigt";
    case "changed":
    case "unmatched":
    case "foreign":
    case "duplicate":
    case "wrong-type":
    case "occupied":
      return "Offen";
    default:
      return row.state satisfies never;
  }
}

export function InstanceRows({
  preview,
  busy,
  onApply,
  canEdit,
}: PreviewProps & { readonly canEdit: boolean }) {
  const [selected, setSelected] = useState<Row>();
  const [active, setActive] = useState<(typeof groups)[number]>("Alle");
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const counts = { Alle: preview.rows.length, Eindeutig: 0, Offen: 0, Bestätigt: 0 };
  const matches = preview.rows.filter((row) => {
    const status = group(row);
    counts[status]++;
    return (
      (active === "Alle" || active === status) &&
      (row.sourceName.toLowerCase().includes(term) || row.targetName?.toLowerCase().includes(term))
    );
  });
  const page = useTablePage(matches, "Weitere Zeilen des Auszugs");
  const exact = counts.Eindeutig;
  return (
    <>
      <div className="app-list-toolbar">
        <strong>
          Vorschau · {preview.controller} · Device Instance {preview.deviceInstance}
        </strong>
        <details>
          <summary>Prüfsumme</summary>
          <code>SHA-256 · {preview.checksum}</code>
        </details>
      </div>
      {selected ? (
        <Single
          row={selected}
          preview={preview}
          busy={busy}
          onApply={onApply}
          onCancel={() => setSelected(undefined)}
        />
      ) : (
        <>
          <div className="app-list-toolbar">
            <div className="app-actions" role="group" aria-label="Treffer im Auszug">
              {groups.map((name) => (
                <Chip
                  key={name}
                  active={name === active}
                  onClick={() => {
                    setActive(name);
                    page.reset();
                  }}
                >
                  {name} ({counts[name].toLocaleString("de-CH")})
                </Chip>
              ))}
            </div>
            <SearchInput
              label="Im Auszug suchen"
              placeholder="Object Name suchen"
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                page.reset();
              }}
            />
          </div>
          {canEdit && exact > 0 ? (
            <div className="app-list-toolbar app-ede-submit">
              <span>
                Alle eindeutigen Zeilen im gesamten Auszug bestätigen. Offene Fälle bleiben
                unverändert.
              </span>
              <Button variant="primary" disabled={busy} onClick={() => onApply({ kind: "bulk" })}>
                {exact === 1
                  ? "1 eindeutigen Treffer"
                  : exact.toLocaleString("de-CH") + " eindeutige Treffer"}{" "}
                übernehmen
              </Button>
            </div>
          ) : null}
          {page.items.length === 0 ? (
            <p role="status">Keine passenden Zeilen im Auszug.</p>
          ) : (
            <TableScroll label="Vorschau der Instanzen">
              <table className="il-table app-ede-rows">
                <thead>
                  <tr>
                    <th scope="col">Zeile</th>
                    <th scope="col">Object Name</th>
                    <th scope="col">Bisher</th>
                    <th scope="col">Auszug</th>
                    <th scope="col">Ergebnis</th>
                  </tr>
                </thead>
                <tbody>
                  {page.items.map((row) => (
                    <tr key={row.position}>
                      <th scope="row" data-label="Zeile">
                        {row.position}
                      </th>
                      <td data-label="Object Name" className="il-mono">
                        {row.sourceName}
                        {row.targetName && row.targetName !== row.sourceName ? (
                          <div>→ {row.targetName}</div>
                        ) : null}
                      </td>
                      <td data-label="Bisher">{row.previous ?? "–"}</td>
                      <td data-label="Auszug">
                        {row.type} {row.instanceNumber}
                      </td>
                      <td data-label="Ergebnis">
                        {stateLabels[row.state]}
                        {canEdit && (row.state === "changed" || row.state === "unmatched") ? (
                          <div>
                            <Button size="sm" disabled={busy} onClick={() => setSelected(row)}>
                              Einzeln prüfen
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {page.navigation}
          {preview.missing.length > 0 ? <Missing missing={preview.missing} /> : null}
        </>
      )}
    </>
  );
}

function Missing({ missing }: Pick<InstancePreview, "missing">) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const hits = term
    ? missing.filter((entry) => entry.objectName.toLowerCase().includes(term))
    : missing;
  const rows = useTablePage(hits, "Weitere Objekte ohne Treffer");
  return (
    <details>
      <summary>Ohne Zuordnung in InfraLink ({missing.length.toLocaleString("de-CH")})</summary>
      <SearchInput
        label="Objekte ohne Zuordnung suchen"
        placeholder="Object Name suchen"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          rows.reset();
        }}
      />
      <ul>
        {rows.items.map((o) => (
          <li key={o.objectName}>
            <code>{o.objectName}</code> · {o.type} {o.instanceNumber ?? "ohne Nummer"}
          </li>
        ))}
      </ul>
      {rows.items.length ? null : <p>Kein Objekt gefunden.</p>}
      {rows.navigation}
    </details>
  );
}

function Single({
  row,
  preview,
  busy,
  onApply,
  onCancel,
}: PreviewProps & { readonly row: Row; readonly onCancel: () => void }) {
  const [name, setName] = useState(row.targetName ?? "");
  const [reason, setReason] = useState("");
  const choices = instanceTargets(row, preview.missing);
  const target = choices.find((o) => o.objectName === name);
  const valid = row.state === "changed" ? name === row.targetName : target !== undefined;
  const candidates = choices.filter((o) => o.objectName.toLowerCase().includes(name.toLowerCase()));
  const previous = row.state === "changed" ? row.previous : target?.instanceNumber;
  return (
    <fieldset className="app-fieldset" disabled={busy}>
      <legend>Einzelentscheid · Zeile {row.position}</legend>
      <span>
        Auszug · <code>{row.sourceName}</code> · {row.type} {row.instanceNumber}
      </span>
      {row.targetName ? (
        <span>
          InfraLink · <code>{name}</code>
        </span>
      ) : (
        <>
          <Field
            label="Vollständiger Zielname"
            required
            mono
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            hint="Ein Objekt ohne Treffer mit gleichem Typ wählen. Der Name aus der B5 bleibt erhalten."
          />
          {valid ? null : (
            <div className="app-form">
              {candidates.slice(0, 6).map((o) => (
                <Button
                  key={o.objectName}
                  className="app-ede-target"
                  onClick={() => setName(o.objectName)}
                >
                  {o.objectName}
                </Button>
              ))}
              {candidates.length > 6 ? (
                <span>
                  Die ersten 6 von {candidates.length.toLocaleString("de-CH")} Zielen. Namen zur
                  Eingrenzung eingeben.
                </span>
              ) : null}
              {candidates.length === 0 ? (
                <span>Kein passendes Ziel. Name, Typ und vorhandene Nummern prüfen.</span>
              ) : null}
            </div>
          )}
        </>
      )}
      {valid ? (
        <strong>
          {row.type} · bisher {previous ?? "ohne Nummer"} → {row.instanceNumber}
        </strong>
      ) : null}
      <Field
        label="Begründung"
        required
        maxLength={500}
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <div className="app-actions">
        <Button onClick={onCancel}>Zurück zur Vorschau</Button>
        <Button
          variant="primary"
          disabled={!valid || !reason.trim()}
          onClick={() =>
            onApply({
              kind: "single",
              position: row.position,
              targetName: name,
              reason: reason.trim(),
            })
          }
        >
          Einzeln bestätigen
        </Button>
      </div>
    </fieldset>
  );
}
