import { useState } from "react";
import { HW_POINTS, isOneOf } from "@infralink/domain";
import type { HwPoint, IoPoint } from "@infralink/domain";
import type { Wiring } from "../../api/hardware-queries.ts";
import { Button, Field, SearchInput } from "../../design-system/index.ts";
import { pointPage } from "./hardware-edit.ts";

type PickPoint = { kind: HwPoint; choose: (point: IoPoint) => void };
export function HardwarePoints({
  plan,
  assigned,
  pick,
}: {
  plan: Wiring;
  assigned: ReadonlySet<string>;
  pick?: PickPoint;
}) {
  const [term, search] = useState("");
  const [page, go] = useState(0);
  const [filter, setFilter] = useState<HwPoint>();
  const kind = pick?.kind ?? filter;
  const result = pointPage(plan, assigned, kind, term, page);
  const sources = new Map(plan.needs.map((n) => [n.id, n]));
  return (
    <div className="app-eng-stack">
      <div className="app-eng-actions">
        <SearchInput
          label="Offene Punkte suchen"
          placeholder="Object Name oder Beschreibung"
          value={term}
          onChange={(e) => {
            search(e.target.value);
            go(0);
          }}
        />
        {!pick ? (
          <Field
            label="Signalart"
            options={[
              { value: "", label: "Alle Typen" },
              ...HW_POINTS.map((value) => ({ value, label: value })),
            ]}
            value={filter ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setFilter(isOneOf(HW_POINTS, v) ? v : undefined);
              go(0);
            }}
          />
        ) : null}
      </div>
      {result.rows.length ? (
        <div className="app-table-scroll" role="region" aria-label="Punkteliste" tabIndex={0}>
          <table className="il-table app-table">
            <caption className="il-visually-hidden">Noch nicht zugewiesene Hardwarepunkte</caption>
            <thead>
              <tr>
                <th>Object Name</th>
                <th>Beschreibung</th>
                <th>Typ</th>
                <th>Nr.</th>
                {pick ? <th>Belegung</th> : null}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((point) => {
                const n = sources.get(point.objectId);
                return (
                  <tr key={point.key}>
                    <td className="il-mono">{n?.name}</td>
                    <td>{n?.description || "offen"}</td>
                    <td className="il-mono">{point.kind}</td>
                    <td className="il-mono">{point.ordinal}</td>
                    {pick ? (
                      <td>
                        <Button
                          size="sm"
                          aria-label={
                            "Zuweisen · " + n?.name + " · " + point.kind + " " + point.ordinal
                          }
                          onClick={() =>
                            pick.choose({
                              objectId: point.objectId,
                              kind: point.kind,
                              ordinal: point.ordinal,
                            })
                          }
                        >
                          Zuweisen
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">
          {term || page
            ? "Keine Treffer auf dieser Seite."
            : "Keine offenen Punkte für diese Auswahl."}
        </p>
      )}
      {page > 0 || result.more ? (
        <div className="app-eng-actions">
          <Button size="sm" disabled={page === 0} onClick={() => go(page - 1)}>
            Zurück
          </Button>
          Seite {page + 1}
          <Button size="sm" disabled={!result.more} onClick={() => go(page + 1)}>
            Weiter
          </Button>
        </div>
      ) : null}
    </div>
  );
}
