import { AreaSummary, ProofLine, Readiness } from "./Readiness.tsx";
import { PILOT_SOURCES, pilotState, samePilotTarget } from "@infralink/domain";
import type { PilotAction, PilotStart, PilotStep, ProofContext } from "@infralink/domain";
import { Button, Tag } from "../../design-system/index.ts";
import { at, modes, roles, sources, states } from "./pilot-labels.ts";
import type { PilotEdit } from "./pilot-labels.ts";

type Entry = PilotStep & { readonly createdAt: string; readonly author: string };
type Props = {
  readonly context: ProofContext;
  readonly entries: ReadonlyArray<Entry>;
  readonly editable: boolean;
  readonly onEdit: (task: PilotEdit) => void;
};

function Baseline({ start }: { readonly start: PilotStart }) {
  return (
    <details>
      <summary>Auftrag, Quellstände und Zuständigkeiten</summary>
      <div className="app-eng-stack">
        <div className="app-pilot-grid">
          <p>
            Zeitraum · {start.from} bis {start.until}
          </p>
          <p>Umgebung · {start.environment}</p>
          <p>Software · {start.software}</p>
          <p>Katalog · {start.catalog}</p>
        </div>
        <p>
          Umfang · {start.scope}
          <br />
          Ausnahmen · {start.exceptions}
        </p>
        <p>Die Anlagedatenbank bleibt für importierte Stammdaten führend.</p>
        <dl className="app-pilot-grid">
          {PILOT_SOURCES.map((source) => (
            <div key={source}>
              <dt>{sources[source]}</dt>
              <dd>
                {start[source].revision} · {start[source].date}
                <br />
                {start[source].reference}
                <br />
                SHA-256 · <code>{start[source].checksum}</code>
              </dd>
            </div>
          ))}
        </dl>
        <p>Meldewege und Korrekturfreigaben · {start.agreement}</p>
        <dl className="app-pilot-grid">
          {start.contacts.map(({ role, reference }) => (
            <div key={role}>
              <dt>{roles[role]}</dt>
              <dd>{reference ?? "Testrolle"}</dd>
            </div>
          ))}
        </dl>
        <p>
          Gültiger Arbeitsstand · {start.approved}
          <br />
          Wiederherstellungspunkt · {start.restore}
        </p>
        <p>
          Abbruchkriterien · {start.stopCriteria}
          <br />
          Rückfallweg · {start.fallback}
        </p>
      </div>
    </details>
  );
}
function Contents({ action }: { readonly action: PilotAction }) {
  switch (action.kind) {
    case "evidence":
      return <ProofLine entry={action} />;
    case "assessment":
      return (
        <details>
          <summary>
            Gesamtbewertung · {action.positive ? "damals positiv" : "zurückgestellt"} ·{" "}
            {action.basis}
          </summary>
          <p>
            {action.reason} · {roles[action.responsible]} · {action.reference}
          </p>
          <p>Rückfall · {action.fallback}</p>
          <AreaSummary decision={action} />
        </details>
      );
    case "start":
      return (
        <p>
          <strong>Auftrag erfasst</strong> · {modes[action.mode]} · {action.target.cabinetNumber}
        </p>
      );
    case "conflict":
      return (
        <p>
          <strong>Konflikt · {action.subject}</strong>
          <br />
          Bisher {action.current} · Quelle {action.incoming}
          <br />
          Zuständig · {roles[action.responsible]} · Meldeweg {action.channel} · {action.reference}
        </p>
      );
    case "clarify":
      return (
        <p>
          <strong>Konflikt {action.conflict} geklärt</strong> · {action.result}
          <br />
          {action.reference}
        </p>
      );
    case "stop":
    case "rollback":
    case "resume":
      return (
        <p>
          <strong>
            {action.kind === "resume"
              ? "Wiederaufgenommen"
              : action.kind === "stop"
                ? "Angehalten"
                : "Rückfall"}
          </strong>{" "}
          · {action.basis} · {action.reason}
          <br />
          {action.kind === "resume" ? "Nachtest " + action.retest + " · " : ""}
          {action.reference}
        </p>
      );
    default:
      return action satisfies never;
  }
}

export function PilotJournal({ entries, editable, onEdit, context }: Props) {
  const { start, pending, status } = pilotState(entries);
  if (!start) {
    return null;
  }
  const current = context.targets.some((target) => samePilotTarget(target, start.target));
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>
            {modes[start.mode]} · {start.target.cabinetNumber}
          </strong>
          <Tag>{states[status]}</Tag>
          <Tag variant="count">{pending.length} offen</Tag>
        </div>
        <span>
          {start.target.controllers
            .map((item) => item.name + " · " + item.deviceInstance)
            .join(" / ")}
        </span>
      </div>
      {start.mode === "local" ? (
        <p className="app-note">
          Testlauf ohne externe Abnahme. Dieser Auftrag bleibt eine lokale Probe.
        </p>
      ) : null}
      <Baseline start={start} />

      {pending.length > 0 ? (
        <section className="app-eng-stack">
          <strong>Offene Zuordnungskonflikte</strong>
          <p>
            Die Zuordnung bleibt erhalten. Erst mit der zuständigen Stelle klären, dann Nachtest und
            Fortsetzung belegen.
          </p>
          {pending.map((item, i) => (
            <div key={item.version} className="app-eng-heading">
              <Contents action={item.action} />
              {editable ? (
                <Button
                  variant={i === 0 ? "primary" : "secondary"}
                  onClick={() => onEdit({ kind: "clarify", conflict: item.version })}
                >
                  Konflikt {item.version} klären
                </Button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
      {editable ? (
        <div className="app-eng-actions">
          <Button
            variant={status === "running" ? "primary" : "secondary"}
            onClick={() => onEdit({ kind: "conflict" })}
          >
            Konflikt melden
          </Button>
          {status === "running" ? (
            <Button onClick={() => onEdit({ kind: "stop" })}>Lauf anhalten</Button>
          ) : null}
          {status !== "rollback" ? (
            <Button onClick={() => onEdit({ kind: "rollback" })}>Rückfall festhalten</Button>
          ) : null}
          {status !== "running" ? (
            <Button
              disabled={pending.length > 0 || !current}
              variant={pending.length > 0 || !current ? "secondary" : "primary"}
              onClick={() => onEdit({ kind: "resume" })}
            >
              Wiederaufnehmen
            </Button>
          ) : null}
        </div>
      ) : null}
      <div>
        <Readiness entries={entries} context={context} editable={editable} onEdit={onEdit} />
        <strong>Verlauf ({entries.length})</strong>
        {[...entries].reverse().map((entry) => (
          <div key={entry.version} className="app-pilot-line">
            <span>
              Nr. {entry.version} · {at(entry.createdAt)} · {entry.author}
            </span>
            <Contents action={entry.action} />
          </div>
        ))}
      </div>
    </div>
  );
}
