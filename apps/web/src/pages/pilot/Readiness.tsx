import {
  pilotReadiness,
  pilotAreaLabels,
  PILOT_REQUIREMENTS,
  proofStatuses,
  voteLabels,
} from "@infralink/domain";
import type { Assessment, PilotEvidence, PilotStep, ProofContext } from "@infralink/domain";
import { Button, Tag } from "../../design-system/index.ts";
import { roles } from "./pilot-labels.ts";
import type { PilotEdit } from "./pilot-labels.ts";

export const priorities = { high: "Hoch", normal: "Normal", low: "Tief" } satisfies Record<
  Assessment["areas"][number]["priority"],
  string
>;
const quantity = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 3 });
export function ProofLine({ entry }: { readonly entry: PilotEvidence }) {
  const metrics = entry.measurements;
  return (
    <div>
      <p>
        <strong>
          {PILOT_REQUIREMENTS[entry.check].label} · {proofStatuses[entry.state]}
        </strong>
        {entry.follows ? " · Nachtest zu Nr. " + entry.follows : ""}
      </p>
      <p>
        {entry.basis} · {roles[entry.responsible]} · {entry.reference ?? "Nachweis offen"}
      </p>
      <p>
        {entry.result}
        {entry.next ? " · Weiteres Vorgehen · " + entry.next : ""}
      </p>
      {metrics?.kind === "load" ? (
        <p>
          {quantity.format(metrics.controllers)} SPS · {quantity.format(metrics.objects)} Objekte ·
          Liste {quantity.format(metrics.listMs)} ms · Anlegen {quantity.format(metrics.createMs)}{" "}
          ms · B5-Import {quantity.format(metrics.importMs)} ms · Export{" "}
          {quantity.format(metrics.exportMs)} ms · Live {quantity.format(metrics.liveMs)} ms
        </p>
      ) : metrics ? (
        <p>
          Datenverlust {quantity.format(metrics.lossSeconds)} s · Rückkehr des Dienstes{" "}
          {quantity.format(metrics.serviceSeconds)} s
        </p>
      ) : null}
    </div>
  );
}
export function AreaSummary({ decision }: { readonly decision: Assessment }) {
  return (
    <div className="app-pilot-grid">
      {decision.areas.map((item) => (
        <div key={item.area}>
          <strong>{pilotAreaLabels[item.area]}</strong>
          <p>
            {voteLabels[item.vote]} · {item.scope}
          </p>
          <p>Excel · {item.excel}</p>
          <p>
            {item.task} · {roles[item.responsible]} · Priorität {priorities[item.priority]}
            {item.due ? " · " + item.due : ""}
          </p>
        </div>
      ))}
    </div>
  );
}

type Props = {
  readonly entries: ReadonlyArray<PilotStep>;
  readonly context: ProofContext;
  readonly editable: boolean;
  readonly onEdit: (edit: PilotEdit) => void;
};
export function Readiness({ entries, context, editable, onEdit }: Props) {
  const assessment = pilotReadiness(entries, context);
  const { ready, positive, checks } = assessment;
  const count = checks.filter((item) => item.met).length;
  const decisions = entries.flatMap((entry) =>
    entry.action.kind === "assessment" ? [{ version: entry.version, action: entry.action }] : [],
  );
  const last = decisions.at(-1);
  return (
    <section className="app-eng-stack app-pilot-readiness" aria-label="Abnahmereife">
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>Abnahmereife</strong>
          <Tag variant="count">
            {count} von {checks.length} erfüllt
          </Tag>
          <strong>
            {positive
              ? "Positiv bewertet"
              : ready
                ? "Pflichtbelege vollständig"
                : "Positive Bewertung gesperrt"}
          </strong>
        </div>
        {editable ? (
          <Button onClick={() => onEdit({ kind: "assessment" })}>Gesamtbewertung erfassen</Button>
        ) : null}
      </div>
      {!assessment.targetCurrent ? (
        <p className="app-note">
          Die Zuordnung von Schrank und SPS hat sich geändert. Für die geänderte Grundlage einen
          neuen Auftrag anlegen.
        </p>
      ) : null}
      <p>
        Für externe Bestätigungen braucht es den Beleg der zuständigen Stelle. Ein neuer Eintrag
        erfordert eine erneute Bewertung.
      </p>
      <ul className="app-pilot-checks">
        {checks.map(({ key, last, met, attempts, state, stale, failures }) => {
          const spec = PILOT_REQUIREMENTS[key];
          const label = last ? "Nachtest" : "Prüfen";
          return (
            <li
              key={key}
              className="app-pilot-check"
              data-state={stale ? "failed" : state}
              data-met={met}
            >
              <div>
                {spec.label}
                <p>{roles[last?.action.responsible ?? spec.responsible]}</p>
              </div>
              <div>
                <Tag className="app-pilot-state">
                  {stale ? "Vergleich nicht mehr aktuell" : proofStatuses[state]}
                </Tag>
                <p>
                  {met
                    ? "Erfüllt"
                    : stale || state === "failed"
                      ? "Nachtest nötig"
                      : spec.external
                        ? "Externe Bestätigung nötig"
                        : "Nachweis nötig"}
                </p>
              </div>
              <div>
                {last ? (
                  <>
                    <span>
                      {last.action.basis} · {last.action.reference ?? "Kein Beleg"}
                    </span>
                    <p>
                      Nr. {last.version} ·{" "}
                      {attempts === 1 ? "Erstprüfung" : "Nachtest " + (attempts - 1)}
                    </p>
                    {last.action.next ? <p>{last.action.next}</p> : null}
                  </>
                ) : (
                  "–"
                )}
              </div>
              {editable ? (
                <Button
                  size="sm"
                  aria-label={label + " · " + spec.label}
                  onClick={() => onEdit({ kind: "evidence", check: key, previous: last })}
                >
                  {label}
                </Button>
              ) : null}
              {last && failures.length > 0 ? (
                <details className="app-pilot-attempts">
                  <summary>
                    {failures.length} {failures.length === 1 ? "Fehlversuch" : "Fehlversuche"} ·{" "}
                    {last.action.state === "failed"
                      ? "Ergebnis ansehen"
                      : "Mit Nachtest vergleichen"}
                  </summary>
                  <div className="app-pilot-grid">
                    {failures.map((item) => (
                      <div key={item.version}>
                        <strong>Nr. {item.version}</strong>
                        <ProofLine entry={item.action} />
                      </div>
                    ))}
                    {last.action.state !== "failed" ? (
                      <div>
                        <strong>Nr. {last.version}</strong>
                        <ProofLine entry={last.action} />
                      </div>
                    ) : null}
                  </div>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
      {last ? (
        <div className="app-eng-stack">
          <p>
            Gesamtbewertung Nr. {last.version} · {last.action.basis} ·{" "}
            {last.action.positive ? (positive ? "Bestätigt" : "Früherer Stand") : "Zurückgestellt"}
          </p>
          <AreaSummary decision={last.action} />
        </div>
      ) : (
        <p>B5-Objektliste, Stammdaten und Makros sind noch einzeln zu beurteilen.</p>
      )}
    </section>
  );
}
