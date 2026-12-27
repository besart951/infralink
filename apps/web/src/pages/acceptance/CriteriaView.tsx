import { inspectionKinds } from "@infralink/domain";
import type { AcceptanceView } from "../../api/acceptance-queries.ts";
import { Button, Tag } from "../../design-system/index.ts";
import { sourceName, description, stamp, openLabel } from "./acceptance-display.ts";

export function CriteriaView({ view, approve }: { view: AcceptanceView; approve: () => void }) {
  const { criteria, receipts, releases } = view;
  return (
    <div className="app-accept-criteria">
      <div className="app-eng-heading">
        <div>
          <strong>Prüfkriterien</strong> {criteria ? <Tag>v{criteria.version}</Tag> : null}
          {criteria ? (
            <p>
              {criteria.reference} · {sourceName(view, criteria.sourceId)}
            </p>
          ) : (
            <p>
              {view.previewId
                ? "Keine freigegebene Prüfbasis."
                : "Zuerst im aktiven Projekt eine SPS-Übergabe festhalten."}
            </p>
          )}
        </div>
        {view.owner && view.previewId ? (
          <Button onClick={approve}>
            {criteria ? "Neue Fassung freigeben" : "Prüfkriterien freigeben"}
          </Button>
        ) : null}
      </div>
      {criteria ? (
        <>
          <div className="app-eng-actions">
            {view.coverage
              .filter((c) => criteria.kinds.includes(c.kind))
              .map((c) => (
                <span key={c.kind} data-hold={c.open > 0}>
                  {inspectionKinds[c.kind]} · {c.total - c.open} von {c.total} geprüft
                </span>
              ))}
          </div>
          <p className="il-field-hint">
            {criteria.allowMajor
              ? "Begründete Einzelentscheide für wesentliche Mängel zulässig."
              : "Wesentliche Mängel müssen behoben sein."}
          </p>
        </>
      ) : null}
      {releases.length ? (
        <details>
          <summary>Freigaben und Abnahmen ({releases.length + receipts.length})</summary>
          <div className="app-accept-body">
            {receipts.toReversed().map((r) => (
              <details key={r.version}>
                <summary>
                  {r.name} · {stamp(r)}
                </summary>
                <p>
                  SPS-Revision {r.revision} · {r.criteria.reference} · Kriterien v
                  {r.criteria.version} · {sourceName(view, r.criteria.sourceId)}
                </p>
                {r.rounds.map((round) => (
                  <p key={round.sourceId}>
                    {sourceName(view, round.sourceId)} · Prüfstand v{round.version}
                  </p>
                ))}
                <p>
                  {openLabel(r.items.filter((item) => item.stage !== "resolved").length)} bei
                  Abnahme
                </p>
                <ul>
                  {r.items.map((item) => (
                    <li key={item.id}>
                      {item.title} · {description(item)}
                      {item.exception === r.criteria.version ? " · Einzelentscheid" : ""}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
            {releases.toReversed().map((r) => (
              <div key={r.version}>
                <strong>
                  v{r.version} · {r.criteria.reference}
                </strong>{" "}
                · {stamp(r)}
                <p>
                  {sourceName(view, r.criteria.sourceId)} ·{" "}
                  {r.criteria.kinds.map((k) => inspectionKinds[k]).join(", ")} ·{" "}
                  {r.criteria.allowMajor ? "Einzelentscheid zulässig" : "Keine Ausnahme"}
                </p>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
