import { approvedPairs, compareRevisions, reconcileRevision } from "@infralink/domain";
import type { RevisionChoice } from "@infralink/domain";
import { useMemo, useState } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { activatePlan, planKey, planQuery } from "../../api/plan-queries.ts";
import type { Activation, PlanData, PlanScope } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Dialog, Field, Tag, Toggle } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { itemCount, planValidation } from "./plan-edit.ts";
import { encodeTarget, decodeTarget } from "./plan-review.ts";
import {
  Affected,
  AreaChanges,
  FieldResolution,
  PositionValues,
  positionTitle,
} from "./RevisionDetails.tsx";
import { RevisionPane } from "./RevisionPane.tsx";
import { seriesName } from "./PlanSeries.tsx";
import "./plans.css";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/plaene/$planId/vergleich/$fromId");
const editor = "/m/$tenantId/projekte/$projectId/plaene/$planId";
const statuses = {
  same: "Gleich",
  changed: "Geändert",
  candidate: "Vorschlag",
  missing: "Fehlt",
  ambiguous: "Unklar",
} as const;
type Decision = Activation["decisions"][number];
type Pair = { scope: PlanScope; left: PlanData; right: PlanData; reload: () => void };
export function PlanComparisonPage() {
  const { tenantId, projectId, planId, fromId } = route.useParams();
  const scope = { tenantId, projectId, planId };
  const a = useQuery(planQuery({ ...scope, planId: fromId })),
    b = useQuery(planQuery(scope));
  const [attempt, setAttempt] = useState(0);
  if (
    (a.isError && (!a.data || [401, 403, 404].includes(problemOf(a.error)?.status ?? 0))) ||
    (b.isError && (!b.data || [401, 403, 404].includes(problemOf(b.error)?.status ?? 0)))
  ) {
    return (
      <LoadError
        error={a.error ?? b.error}
        onRetry={() => {
          void a.refetch();
          void b.refetch();
        }}
      />
    );
  }
  if (!a.data || !b.data) {
    return <p role="status">Revisionen werden geladen …</p>;
  }
  if (a.data.id === b.data.id || a.data.revision.seriesId !== b.data.revision.seriesId) {
    return <p role="alert">Bitte zwei verschiedene Revisionen derselben Planreihe wählen.</p>;
  }
  return (
    <Comparison
      key={fromId + planId + attempt}
      scope={scope}
      left={a.data}
      right={b.data}
      reload={() => setAttempt(attempt + 1)}
    />
  );
}
function initial(results: ReturnType<typeof compareRevisions>) {
  const result = new Map<string, Decision>();
  for (const r of results) {
    if (r.selected) {
      result.set(r.previousId, {
        previousId: r.previousId,
        action: "match",
        targetId: r.selected,
        corrections: false,
        link: false,
      });
    }
  }
  return result;
}
const deviceIds = (data: PlanData) =>
  data.links.map((l) => [l.positionId, l.device?.id, l.device?.version].join(":")).join("/");
function Comparison({ scope, left: liveA, right: liveB, reload }: Pair) {
  const [{ left, right }] = useState({ left: liveA, right: liveB });
  const a = left.drawing,
    b = right.drawing;
  const links = useMemo(
    () => ({
      previous: new Map(left.links.map((l) => [l.positionId, l.device?.id ?? null])),
      next: new Map(right.links.map((l) => [l.positionId, l.device?.id ?? null])),
    }),
    [left, right],
  );
  const rows = useMemo(() => compareRevisions(a, b, links), [a, b, links]);
  const confirmed = useMemo(() => approvedPairs(left, right), [left, right]);
  const [decisions, setDecisions] = useState(() =>
    confirmed ? new Map<string, Decision>(confirmed) : initial(rows),
  );
  function caption(i: number) {
    const entry = rows[i];
    if (!entry) {
      return "Fehlt";
    }
    if (!confirmed) {
      return statuses[entry.state];
    }
    const original = confirmed.get(entry.previousId),
      now = decisions.get(entry.previousId);
    if (now?.action === "match") {
      return original?.action === "match" && now.targetId === original.targetId
        ? "Bestätigt"
        : "Zum Vergleich";
    }
    if (!now) {
      return "Ohne bestätigtes Paar";
    }
    return now.action === "defer" ? "Zurückgestellt" : "Entfallen";
  }

  const [choices, setChoices] = useState(() => new Map<string, RevisionChoice>());
  const [index, setIndex] = useState(0);
  const [touched, setTouched] = useState(false);
  const [inspect, setInspect] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [fieldLimit, setFieldLimit] = useState(20);
  const [reopen, setReopen] = useState(false);
  const editable =
    left.canEdit &&
    right.canEdit &&
    left.revision.status === "active" &&
    right.revision.status === "review";
  const stale =
    left.version !== liveA.version ||
    right.version !== liveB.version ||
    deviceIds(left) !== deviceIds(liveA) ||
    deviceIds(right) !== deviceIds(liveB) ||
    liveB.canEdit !== right.canEdit ||
    liveA.canEdit !== left.canEdit;
  const row = rows[index],
    p = a.positions[index];
  const d = row ? decisions.get(row.previousId) : undefined;
  const match = d?.action === "match" ? d : undefined;
  const oldLink = left.links.find((l) => l.positionId === p?.id);
  const linked = right.links.find((l) => l.positionId === (inspect ?? match?.targetId));
  function different(previousId: string, targetId: string) {
    return (
      links.previous.has(previousId) &&
      links.next.has(targetId) &&
      (!links.previous.get(previousId) ||
        links.previous.get(previousId) !== links.next.get(targetId))
    );
  }
  const used = new Map<string, string>();
  for (const item of decisions.values()) {
    if (item.action === "match") {
      used.set(item.targetId, item.previousId);
    }
  }
  const targets = useMemo(
    () => b.positions.map((x, i) => ({ id: x.id, label: positionTitle(x, i) })),
    [b],
  );
  const unassigned = targets.filter((x) => !used.has(x.id));
  const undecided = rows.filter((r) => !decisions.has(r.previousId));
  const taken = [...decisions.values()];
  const deferred =
    taken.filter((r) => r.action === "defer").length +
    left.cases.filter((c) => c.action === "defer").length;
  const removed = taken.filter((r) => r.action === "remove").length;
  const transfers = taken.filter((r) => r.action === "match" && r.link).length;
  const conflicts = taken.filter(
    (r) => r.action === "match" && different(r.previousId, r.targetId) && !r.keepDifferentLink,
  );
  const preview = useMemo(
    () =>
      reconcileRevision(
        left.initialDrawing,
        a,
        b,
        [...decisions.values()],
        [...choices.values()],
        right.initialDrawing,
      ),
    [a, b, left.initialDrawing, decisions, choices, right.initialDrawing],
  );
  const result = preview.ok ? preview.value : undefined;
  const warning = result ? planValidation(result.drawing) : preview.ok ? null : preview.error;
  const blocked =
    !!conflicts.length || stale || !result || !!result.unresolved || !!warning || !editable;
  const session = useQuery(sessionQuery);
  const client = useQueryClient();
  const activation = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(client, session.data);
      const keys = new Set(result?.fields.map((f) => f.key));
      return activatePlan(scope, {
        previous: { id: left.id, version: left.version },
        version: right.version,
        decisions: taken,
        choices: [...choices.values()].filter((c) => keys.has(c.key)),
      });
    },
    onSettled: async () => {
      setConfirm(false);
      await client.invalidateQueries({ queryKey: planKey(scope) });
    },
  });
  function focus(i: number) {
    setIndex(i);
    setInspect(undefined);
  }
  function update(next: Decision | undefined) {
    if (!row) {
      return;
    }
    const revised = new Map(decisions);
    if (next) {
      revised.set(row.previousId, next);
    } else {
      revised.delete(row.previousId);
    }
    setDecisions(revised);
    setTouched(true);
    setInspect(undefined);
    if (
      match &&
      (!next || next.action !== "match" || match.targetId !== next.targetId || !next.corrections)
    ) {
      setChoices(
        new Map(
          [...choices].filter(([key]) => !key.startsWith("position:" + match.targetId + ":")),
        ),
      );
    }
  }
  function selectTarget(v: string) {
    if (!p) {
      return;
    }
    if (v === "defer" || v === "remove") {
      update({ action: v, previousId: p.id });
    } else if (decodeTarget(v)) {
      update({
        previousId: p.id,
        action: "match",
        targetId: decodeTarget(v) ?? "",
        link: false,
        corrections: false,
      });
    } else {
      update(undefined);
    }
  }
  const options = targets
    .filter((t) => !used.has(t.id) || used.get(t.id) === p?.id)
    .map((t) => ({ ...t, value: encodeTarget(t.id), rank: row?.suggestions.indexOf(t.id) ?? -1 }))
    .map((t) => ({ ...t, label: (!confirmed && t.rank >= 0 ? "Vorschlag · " : "") + t.label }))
    .sort((x, y) => (x.rank < 0 ? Infinity : x.rank) - (y.rank < 0 ? Infinity : y.rank));
  const rightId = inspect ?? match?.targetId;
  if (activation.isSuccess) {
    return (
      <section className="app-view">
        <h2>Rev. {right.revision.index} ist aktuell</h2>
        <p role="status">
          Rev. {left.revision.index} wurde archiviert. Offene Klärfälle · {deferred}
        </p>
        <Link className="il-btn il-btn-primary" to={editor} params={scope}>
          Aktuellen Plan öffnen
        </Link>
      </section>
    );
  }
  return (
    <section className="plan-editor" aria-label="Revisionsvergleich">
      <title>Revisionsvergleich · InfraLink</title>
      <header className="plan-bar">
        <div className="plan-title">
          <Link
            className="il-btn il-btn-ghost"
            to="/m/$tenantId/projekte/$projectId/plaene"
            params={{ tenantId: scope.tenantId, projectId: scope.projectId }}
          >
            ‹ Pläne
          </Link>
          <h2 title={seriesName(right.revision)}>{seriesName(right.revision)}</h2>
          <Tag>
            {left.revision.index} → {right.revision.index}
          </Tag>
        </div>
        <div className="plan-actions">
          <Link to={editor} params={scope} className="il-btn il-btn-ghost">
            {right.canEdit ? "Zielplan bearbeiten" : "Zielplan öffnen"}
          </Link>
          {editable ? (
            <Button
              variant="primary"
              disabled={blocked || activation.isPending}
              onClick={() => setConfirm(true)}
            >
              Aktivierung prüfen
            </Button>
          ) : (
            <Tag>Nur Vergleich</Tag>
          )}
        </div>
      </header>
      {stale && !activation.isPending ? (
        <div className="plan-message plan-actions" role="alert">
          Ein Plan oder Feldgerät wurde geändert.
          <Button onClick={() => setReopen(true)}>Vergleich neu laden</Button>
        </div>
      ) : null}
      {activation.isError ? (
        <p className="plan-message" role="alert">
          {problemOf(activation.error)?.message ??
            "Aktivierung fehlgeschlagen. Bitte erneut prüfen."}
        </p>
      ) : null}
      <div className="rev-compare" inert={activation.isPending}>
        <div className="rev-pane-row">
          <RevisionPane
            plan={left}
            scope={{ ...scope, planId: left.id }}
            id={p?.id}
            focus={(id) => focus(a.positions.findIndex((x) => x.id === id))}
          />
          <RevisionPane plan={right} scope={scope} id={rightId} focus={setInspect} />
        </div>
        <div className="rev-review">
          <div className="plan-headline">
            <h3>
              Positionen · {a.positions.length} → {b.positions.length}
            </h3>
            <div className="plan-actions">
              <Tag>{used.size} zugeordnet</Tag>
              <Tag>{unassigned.length} ohne Vorgänger</Tag>
              {undecided.length ? (
                <Button
                  size="sm"
                  onClick={() => focus(rows.findIndex((r) => !decisions.has(r.previousId)))}
                >
                  Offen · {undecided.length}
                </Button>
              ) : null}
              {editable && undecided.length ? (
                <Button
                  size="sm"
                  onClick={() => {
                    const revised = new Map(decisions);
                    for (const r of undecided) {
                      revised.set(r.previousId, { previousId: r.previousId, action: "defer" });
                    }
                    setDecisions(revised);
                    setTouched(true);
                  }}
                >
                  Alle offenen zurückstellen
                </Button>
              ) : null}
            </div>
          </div>
          {confirmed ? (
            <p>
              Ausgangsauswahl gemäss bestätigter Übernahme. Änderungen in dieser Ansicht gelten nur
              für den Vergleich.
            </p>
          ) : null}
          {p && row ? (
            <>
              <div className="rev-pair">
                <Field
                  label="Bisherige Position"
                  value={String(index)}
                  onChange={(e) => focus(Number(e.target.value))}
                  options={a.positions.map((v, i) => ({
                    value: String(i),
                    label:
                      positionTitle(v, i) +
                      " · " +
                      caption(i) +
                      (!decisions.has(v.id) ? " · offen" : ""),
                  }))}
                />
                <Field
                  label={editable ? "Zuordnung in der neuen Revision" : "Vergleichsposition"}
                  value={match ? encodeTarget(match.targetId) : (d?.action ?? "")}
                  onChange={(e) => selectTarget(e.target.value)}
                  options={[
                    { value: "", label: "Kein Ziel gewählt" },
                    ...options,
                    ...(!editable && d && d.action !== "match"
                      ? [
                          {
                            value: d.action,
                            label:
                              d.action === "remove"
                                ? "Bei Aktivierung entfallen"
                                : "Bei Aktivierung zurückgestellt",
                          },
                        ]
                      : []),
                    ...(editable
                      ? [
                          { value: "defer", label: "Als Klärfall zurückstellen" },
                          { value: "remove", label: "Entfall bestätigen" },
                        ]
                      : []),
                  ]}
                />
              </div>
              <div className="plan-actions">
                <Button size="sm" disabled={index <= 0} onClick={() => focus(index - 1)}>
                  ‹ Zurück
                </Button>
                <Button
                  size="sm"
                  disabled={index >= rows.length - 1}
                  onClick={() => focus(index + 1)}
                >
                  Weiter ›
                </Button>
                <Tag>{caption(index)}</Tag>
                {!confirmed && row.state === "ambiguous" ? (
                  <span>Kennzeichen doppelt oder Geräteart abweichend.</span>
                ) : null}
                {!confirmed && row.state === "missing" ? (
                  <span>
                    {editable
                      ? "Fehlendes Symbol im Zielplan markieren oder hier entscheiden."
                      : "Kein eindeutiger Treffer im Zielplan."}
                  </span>
                ) : null}
                {inspect && inspect !== match?.targetId ? (
                  <>
                    <Tag>Ansicht · {targets.find((t) => t.id === inspect)?.label}</Tag>
                    {used.has(inspect) ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          focus(a.positions.findIndex((x) => x.id === used.get(inspect)))
                        }
                      >
                        Zur Zuordnung
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => selectTarget(encodeTarget(inspect))}>
                        Als Ziel wählen
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setInspect(undefined)}>
                      Ansicht zurücksetzen
                    </Button>
                  </>
                ) : null}
              </div>
              <PositionValues
                left={a}
                right={b}
                prior={p.id}
                current={rightId}
                source={left.initialDrawing}
                incoming={right.initialDrawing}
              />
              <div className="plan-actions">
                <Affected label="Bisher" link={oldLink} />
                <Affected label="Ziel" link={linked} />
                {editable && match && (!inspect || inspect === match.targetId) ? (
                  <>
                    <label className="plan-actions">
                      <Toggle
                        label="Korrekturen einbeziehen"
                        checked={match.corrections}
                        onChange={(e) => update({ ...match, corrections: e.target.checked })}
                      />
                      Korrekturen einbeziehen
                    </label>
                    {different(match.previousId, match.targetId) ? (
                      <label className="plan-actions">
                        <Toggle
                          label="Abweichendes Gerät im Zielplan beibehalten"
                          checked={!!match.keepDifferentLink}
                          onChange={(e) =>
                            update({ ...match, keepDifferentLink: e.target.checked })
                          }
                        />
                        Abweichendes Gerät im Zielplan beibehalten
                      </label>
                    ) : null}
                    {oldLink?.device && !linked ? (
                      <label className="plan-actions">
                        <Toggle
                          label="Geräteverknüpfung übernehmen"
                          checked={match.link}
                          onChange={(e) =>
                            update({
                              ...match,
                              link: e.target.checked,
                              deviceVersion: oldLink.device?.version,
                            })
                          }
                        />
                        Geräteverknüpfung übernehmen
                      </label>
                    ) : null}
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {unassigned.length ? (
            <Field
              label="Neue Positionen ohne Zuordnung anzeigen"
              value={unassigned.some((t) => t.id === inspect) ? inspect : ""}
              options={[
                { value: "", label: "Im Zielplan anzeigen …" },
                ...unassigned.map((t) => ({ value: t.id, label: t.label })),
              ]}
              onChange={(e) => setInspect(e.target.value || undefined)}
            />
          ) : null}
          <AreaChanges left={a} right={b} />

          {editable ? (
            <div className="rev-decisions">
              <h3>Übernahme prüfen</h3>
              {result ? (
                <p role="status">
                  {itemCount(result.fields.length, "Feldvergleich")} ·{" "}
                  {itemCount(result.unresolved, "Entscheid")} offen ·{" "}
                  {itemCount(deferred, "Klärfall", "Klärfälle")} · {removed} entfallen ·{" "}
                  {itemCount(transfers, "Verknüpfung", "Verknüpfungen")} übernehmen
                </p>
              ) : null}
              {conflicts.length ? (
                <p className="plan-message" role="alert">
                  Abweichende Gerätezuordnung einzeln prüfen.{" "}
                  <Button
                    onClick={() =>
                      focus(rows.findIndex((r) => r.previousId === conflicts[0]?.previousId))
                    }
                  >
                    Zum Konflikt
                  </Button>
                </p>
              ) : null}
              {warning ? <p className="plan-message">{warning}</p> : null}
              {result?.fields.slice(0, fieldLimit).map((field) => (
                <FieldResolution
                  key={field.key}
                  field={field}
                  choice={choices.get(field.key)}
                  choose={(choice) => {
                    setChoices(new Map(choices).set(choice.key, choice));
                    setTouched(true);
                  }}
                />
              ))}
              {result && result.fields.length > fieldLimit ? (
                <Button onClick={() => setFieldLimit(fieldLimit + 20)}>
                  Weitere Feldvergleiche
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <UnsavedChangesGuard
        dirty={touched && editable}
        formSaving={activation.isPending}
        onDiscard={() => setTouched(false)}
      />
      {reopen ? (
        <Dialog
          open
          title="Änderungen verwerfen?"
          onRequestClose={() => setReopen(false)}
          footer={
            <>
              <Button onClick={() => setReopen(false)}>Abbrechen</Button>
              <Button variant="danger" onClick={reload}>
                Verwerfen und neu laden
              </Button>
            </>
          }
        >
          Der Vergleich wird mit den neuesten Daten neu gestartet.
        </Dialog>
      ) : null}
      {confirm ? (
        <Dialog
          open
          title={"Rev. " + right.revision.index + " aktivieren?"}
          onRequestClose={() => {
            if (!activation.isPending) {
              setConfirm(false);
            }
          }}
          footer={
            <>
              <Button disabled={activation.isPending} onClick={() => setConfirm(false)}>
                Zurück
              </Button>
              <Button
                variant="primary"
                disabled={blocked || activation.isPending}
                onClick={() => activation.mutate()}
              >
                Revision aktivieren
              </Button>
            </>
          }
        >
          <p>
            Rev. {left.revision.index} wird mit den derzeitigen Gerätedaten archiviert. Feldgeräte
            und SPS-Abnahmen bleiben unverändert.
          </p>
          <p>
            {itemCount(used.size, "Position", "Positionen")} zugeordnet · {removed} entfallen ·{" "}
            {unassigned.length} neu · {itemCount(deferred, "offener Klärfall", "offene Klärfälle")}
          </p>
          <p>
            {itemCount(
              taken.filter((r) => r.action === "match" && r.corrections).length,
              "Position",
              "Positionen",
            )}{" "}
            mit Korrekturprüfung ·{" "}
            {itemCount(result?.fields.length ?? 0, "geprüftes Feld", "geprüfte Felder")}
          </p>
          <p>
            Geräteverknüpfungen übernehmen · {transfers} von {left.links.length}. Im Zielplan
            bereits vorhanden · {right.links.length}.
          </p>
          {stale && !activation.isPending ? (
            <p role="alert">Bitte den Vergleich neu laden.</p>
          ) : null}
        </Dialog>
      ) : null}
    </section>
  );
}
