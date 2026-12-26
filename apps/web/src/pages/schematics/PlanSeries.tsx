import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ProjectScope, PlanList } from "../../api/plan-queries.ts";
import { Button, Field, Tag } from "../../design-system/index.ts";
type Entry = PlanList["revisions"][number];
import { revisionState as state } from "./plan-review.ts";
export function seriesName(r: Pick<Entry, "number" | "title" | "trade">) {
  return [r.number, r.title, r.trade].filter(Boolean).join(" · ");
}
type Props = { scope: ProjectScope; data: PlanList; add: (id: string) => void };
export function PlanSeries({ scope, data, add }: Props) {
  const bySeries = new Map<string, Array<Entry>>();
  for (const r of data.revisions) {
    const rows = bySeries.get(r.seriesId) ?? [];
    rows.push(r);
    bySeries.set(r.seriesId, rows);
  }
  return (
    <div className="rev-groups">
      {[...bySeries].map(([seriesId, rows]) => (
        <Series key={seriesId} scope={scope} data={data} rows={rows} add={add} />
      ))}
    </div>
  );
}

function Series({ scope, data, rows, add }: Props & { rows: Array<Entry> }) {
  const active = rows.find((r) => r.status === "active");
  const [base, setBase] = useState("");
  if (!active) {
    return null;
  }
  const fromId = rows.find((r) => r.id === base)?.id ?? active.id;
  return (
    <section className="rev-series">
      <div className="plan-headline">
        <h3>{seriesName(active)}</h3>
        <div className="plan-actions">
          {rows.length > 1 ? (
            <Field
              label="Vergleichsbasis"
              options={rows.map((r) => ({
                label: "Rev. " + r.index + " · " + state[r.status],
                value: r.id,
              }))}
              value={fromId}
              onChange={(e) => setBase(e.target.value)}
            />
          ) : null}
          {data.canEdit ? (
            <Button size="sm" onClick={() => add(active.id)}>
              Revision laden
            </Button>
          ) : null}
        </div>
      </div>
      <ul className="rev-list">
        {rows.map((r) => {
          const p = data.plans.find((item) => item.id === r.id);
          return (
            <li key={r.id}>
              <strong>Rev. {r.index}</strong>
              <span data-status={r.status} className="rev-state">
                {state[r.status]}
              </span>
              <span className="rev-file">
                {p?.fileName} · Stand {p?.version}
                {r.openCases ? " · " + r.openCases + " offen" : ""}
              </span>
              <span className="plan-actions">
                {r.id !== fromId ? (
                  <Link
                    className="il-btn il-btn-sm"
                    to="/m/$tenantId/projekte/$projectId/plaene/$planId/vergleich/$fromId"
                    params={{ ...scope, planId: r.id, fromId }}
                  >
                    Vergleichen
                  </Link>
                ) : (
                  <Tag>Basis</Tag>
                )}
                <Link
                  className="il-btn il-btn-sm il-btn-ghost"
                  to="/m/$tenantId/projekte/$projectId/plaene/$planId"
                  params={{ ...scope, planId: r.id }}
                >
                  Plan öffnen
                </Link>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
