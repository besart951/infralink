import { getRouteApi, Link } from "@tanstack/react-router";
import { decisionLabels, defectLevels, defectStages, inspectionStates } from "@infralink/domain";
import type { AcceptanceView, CaseLine } from "../../api/acceptance-queries.ts";
import { Button, Flag, Tag } from "../../design-system/index.ts";
import { actionTitle, assignment, description, sourceName, stamp } from "./acceptance-display.ts";
import type { Edit } from "./acceptance-display.ts";
const route = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section");

function Evidence({ line }: { line: CaseLine }) {
  const { problem, latest, item } = line;
  const { tenantId, group, cabinet, controller } = route.useParams();
  if (!problem || !latest) {
    return null;
  }
  return (
    <>
      <p>
        <strong>
          {inspectionStates[problem.outcome]} · v{problem.version}
        </strong>{" "}
        · {stamp(problem)}
      </p>
      <p className="app-accept-note">{problem.note}</p>
      {latest.version !== problem.version ? (
        <p>
          Nachprüfung v{latest.version} · {inspectionStates[latest.outcome]} · {stamp(latest)}{" "}
          {latest.note}
        </p>
      ) : null}
      <div className="app-eng-actions">
        <Link
          className="il-btn il-btn-sm"
          to="/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section"
          params={{ tenantId, group, cabinet, controller, section: "pruefung" }}
          search={{ handoverId: item.sourceId, term: item.title.slice(0, 160) }}
        >
          {line.archived ? "Prüfverlauf öffnen" : "Prüfpunkt öffnen"}
        </Link>
      </div>
    </>
  );
}

export function DefectList({ view, edit }: { view: AcceptanceView; edit: (value: Edit) => void }) {
  if (!view.items.length) {
    return (
      <p className="app-eng-empty">
        {view.total === 0
          ? "Keine passenden Mängel."
          : "Auf dieser Seite liegen keine weiteren Mängel."}
      </p>
    );
  }
  return (
    <ul aria-label="Mängel und Restarbeiten" className="app-accept-list">
      {view.items.map((line) => {
        const { item, actions, hold, trail } = line;
        const waived =
          !line.archived && item.exception !== null && item.exception === view.criteria?.version;
        return (
          <li key={item.id}>
            <details>
              <summary className="app-accept-case">
                <span className="app-accept-row">
                  <span>
                    <strong>{item.title}</strong>
                    <span className="app-accept-sub">
                      {sourceName(view, item.sourceId)}
                      {line.archived ? " · Früheres Projekt" : ""}
                    </span>
                  </span>
                  <span>
                    {item.severity ? <Tag>{defectLevels[item.severity]}</Tag> : null}{" "}
                    {defectStages[item.stage]}
                    {line.late ? <Flag kind="alarm">Überfällig</Flag> : null}
                    {assignment(item) ? (
                      <span className="app-accept-sub">{assignment(item)}</span>
                    ) : null}
                  </span>
                  <span data-hold={!!hold}>
                    {hold ??
                      (item.stage === "resolved"
                        ? "Nachprüfung bestätigt"
                        : waived
                          ? "Einzelentscheid erteilt"
                          : "Kein Sperrgrund")}
                  </span>
                </span>
              </summary>
              <div className="app-accept-body">
                <Evidence line={line} />
                <ol aria-label="Entscheidungsverlauf">
                  {trail.map((entry) => (
                    <li key={entry.version}>
                      <strong>{decisionLabels[entry.action]}</strong> · {stamp(entry)}
                      <p>
                        {description(entry.item)}
                        {entry.action === "waive" ? " · Kriterien v" + entry.item.exception : ""}
                      </p>
                      <p className="app-accept-note">{entry.note}</p>
                    </li>
                  ))}
                </ol>
                {item.stage === "resolved" ? null : (
                  <div className="app-eng-actions">
                    {(["assess", "ready", "resolve", "waive"] as const).map((action) =>
                      actions[action] ? (
                        <Button key={action} onClick={() => edit({ action, line })}>
                          {action === "assess" && item.severity
                            ? "Einstufung ändern"
                            : actionTitle[action]}
                        </Button>
                      ) : null,
                    )}
                  </div>
                )}
                {view.owner && item.severity && item.stage !== "resolved" && !actions.resolve ? (
                  <p className="il-field-hint">
                    Für den Abschluss zuerst die Nachprüfung am Prüfpunkt als bestanden festhalten.
                  </p>
                ) : null}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
