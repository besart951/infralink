import { mergePlan, planRowLabels } from "@infralink/domain";
import type { PlanChoice, Schematic } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { PlanData, PlanScope } from "../../api/plan-queries.ts";
import { planHistoryQuery } from "../../api/plan-queries.ts";
import { Button, Dialog } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { describeField, describeValue } from "./plan-review.ts";
import { planValidation } from "./plan-edit.ts";

type ReviewProps = {
  readonly original: Schematic;
  readonly mine: Schematic;
  readonly current: PlanData;
  readonly resolve: (drawing: Schematic) => void;
  readonly close: () => void;
};

/** FA-708 · Die Auswahl gehört genau zu einem Serverstand (key im Editor). */
export function ResolvePlan({ original, mine, current, resolve, close }: ReviewProps) {
  const [choices, setChoices] = useState<ReadonlyMap<string, PlanChoice>>(new Map());
  const { drawing, conflicts } = mergePlan(
    original,
    mine,
    current.drawing,
    choices,
    new Set(current.links.map((l) => l.positionId)),
  );
  const rows = new Set(conflicts.map((c) => c.key.split(":").slice(0, 2).join(":")));
  const mineLabels = planRowLabels(mine, rows),
    savedLabels = planRowLabels(current.drawing, rows);
  const labels = {
    ...mineLabels,
    ...savedLabels,
    ...planRowLabels(original, rows),
  };
  const invalid = planValidation(drawing);
  const pending = conflicts.some(
    (c) => !choices.get(c.key) || (c.required && choices.get(c.key) !== c.required),
  );
  return (
    <Dialog
      open
      title="Planänderungen vergleichen"
      onRequestClose={close}
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button
            variant="primary"
            disabled={pending || !!invalid || !current.canEdit}
            onClick={() => resolve(drawing)}
          >
            Auswahl speichern
          </Button>
        </>
      }
    >
      <div className="app-form plan-review">
        <p>
          Stand {current.version} enthält weitere Änderungen. Unabhängige Eingaben bleiben auf
          beiden Seiten erhalten.
        </p>
        {conflicts.length ? (
          <p>Für jedes betroffene Feld einen Wert wählen.</p>
        ) : (
          <p>Die Bearbeitungen betreffen verschiedene Felder. Sie können sie zusammen speichern.</p>
        )}
        {conflicts.map((c) => (
          <fieldset className="plan-form" key={c.key}>
            <legend>{describeField(c.key, labels)}</legend>
            {(["mine", "theirs"] as const).map((choice) => (
              <label key={choice}>
                <input
                  type="radio"
                  name={c.key}
                  disabled={!!c.required && c.required !== choice}
                  checked={choices.get(c.key) === choice}
                  onChange={() => setChoices(new Map(choices).set(c.key, choice))}
                />
                {choice === "mine" ? " Mein Entwurf · " : " Gespeichert · "}
                {describeValue(c.key, c[choice], choice === "mine" ? mineLabels : savedLabels)}
              </label>
            ))}
            {c.required ? (
              <small>Die Zuordnung ist in Gebrauch. Der Eintrag muss erhalten bleiben.</small>
            ) : null}
            {c.theirs === undefined && c.key.startsWith("position:") ? (
              <small>
                Die Position wurde verworfen. Ihr Entwurf kann nur als manuelle Position übernommen
                werden.
              </small>
            ) : null}
          </fieldset>
        ))}
        {invalid ? <p role="alert">{invalid}</p> : null}
      </div>
    </Dialog>
  );
}

type Records = Record<string, string>;
function Changes({
  before,
  after,
  labels,
  previousLabels,
}: {
  readonly before: Records;
  readonly after: Records;
  readonly labels: Records;
  readonly previousLabels: Records;
}) {
  const fieldNames = { ...previousLabels, ...labels };
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const [first, setFirst] = useState(0);
  const size = 30;
  return (
    <>
      {keys.length > size ? (
        <div className="plan-actions">
          <Button size="sm" disabled={!first} onClick={() => setFirst(first - size)}>
            Zurück
          </Button>
          <span>
            {first + 1}–{Math.min(first + size, keys.length)} von {keys.length} Feldern
          </span>
          <Button
            size="sm"
            disabled={first + size >= keys.length}
            onClick={() => setFirst(first + size)}
          >
            Weiter
          </Button>
        </div>
      ) : null}
      {keys.length ? (
        <table className="plan-counts plan-delta">
          <thead>
            <tr>
              <th scope="col">Feld</th>
              <th scope="col">Alt</th>
              <th scope="col">Neu</th>
            </tr>
          </thead>
          <tbody>
            {keys.slice(first, first + size).map((key) => (
              <tr key={key}>
                <th scope="row">{describeField(key, fieldNames)}</th>
                <td>{describeValue(key, before[key], previousLabels)}</td>
                <td>{describeValue(key, after[key], labels)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Keine Feldunterschiede aufgezeichnet.</p>
      )}
    </>
  );
}

export function PlanHistory({
  scope,
  close,
}: {
  readonly scope: PlanScope;
  readonly close: () => void;
}) {
  const [cursors, setCursors] = useState<ReadonlyArray<number>>([]);
  const history = useQuery(planHistoryQuery(scope, cursors.at(-1)));
  const next = history.data?.next;
  return (
    <Dialog
      open
      title="Änderungsverlauf"
      onRequestClose={close}
      footer={
        <>
          <Button disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>
            Neuere Stände
          </Button>
          <Button
            disabled={!next}
            onClick={() => {
              if (next) {
                setCursors([...cursors, next]);
              }
            }}
          >
            Ältere Stände
          </Button>
          <Button variant="primary" onClick={close}>
            Schliessen
          </Button>
        </>
      }
    >
      <div className="app-form plan-review">
        {history.isPending ? <p role="status">Verlauf wird geladen …</p> : null}
        {history.isError ? (
          <LoadError error={history.error} onRetry={() => void history.refetch()} />
        ) : null}
        {history.data?.entries.map((e, i) => (
          <details key={e.id} open={i === 0}>
            <summary>
              Stand {e.version} · {e.by ?? "Ehemaliges Mitglied"} ·{" "}
              {new Date(e.at).toLocaleString("de-CH")}
            </summary>
            <Changes
              before={e.before}
              after={e.after}
              labels={e.labels}
              previousLabels={e.previousLabels}
            />
          </details>
        ))}
      </div>
    </Dialog>
  );
}
