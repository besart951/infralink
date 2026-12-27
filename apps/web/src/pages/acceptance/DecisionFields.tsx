import { useState } from "react";
import { allowedDefectLevels, defectLevels, inspectionKinds } from "@infralink/domain";
import { Field, Toggle } from "../../design-system/index.ts";
import type { AcceptanceView, CaseLine } from "../../api/acceptance-queries.ts";
import { description, sourceName } from "./acceptance-display.ts";
import type { Edit } from "./acceptance-display.ts";

function LevelFields({ line, view }: { line: CaseLine; view: AcceptanceView }) {
  const { item } = line;
  const levels = allowedDefectLevels(item.severity);
  const accounts = view.team.filter((person) => !line.archived || person.owner);
  const current = accounts.find((p) => p.id === item.responsible?.id);
  return (
    <>
      <Field
        name="severity"
        label="Einstufung"
        required
        defaultValue={item.severity ?? ""}
        hint={
          item.severity
            ? "Bei einem offenen Mangel lässt sich die Einstufung nur verschärfen."
            : "Kritisch sperrt immer. Ein Hinweis sperrt die Abnahme nicht."
        }
        options={[
          { label: "Bitte wählen", value: "" },
          ...levels.map((value) => ({ label: defectLevels[value], value })),
        ]}
      />
      <div className="app-eng-fields app-accept-assignment">
        <Field
          name="responsibleId"
          label="Zuständig"
          defaultValue={current?.id ?? ""}
          options={[
            { label: "Noch offen", value: "" },
            ...accounts.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <Field
          name="due"
          type="date"
          label="Frist"
          defaultValue={item.due ?? ""}
          min="0001-01-01"
          max="9999-12-31"
        />
      </div>
      <p className="il-field-hint">
        Geringfügige Restarbeiten brauchen ein Konto und eine Frist. Bei wesentlichen Mängeln die
        beiden Angaben gemeinsam erfassen, falls eine Restarbeit vereinbart ist.
      </p>
      {item.exception !== null ? (
        <p className="app-eng-empty">
          Mit einer neuen Einstufung verfällt der frühere Einzelentscheid.
        </p>
      ) : null}
    </>
  );
}
function ApprovalFields({
  view,
  coverage,
  sourceId,
}: {
  view: AcceptanceView;
  sourceId: string;
  coverage: AcceptanceView["coverage"];
}) {
  const current = view.criteria;
  const options = coverage.filter((c) => c.total > 0);
  return (
    <>
      <Field
        name="reference"
        label="Fachquelle mit Stand"
        required
        maxLength={180}
        placeholder="Prüfplan, Fassung und Datum"
        defaultValue={current?.reference ?? ""}
      />
      <fieldset className="app-accept-kinds" key={sourceId}>
        <legend>Erforderliche Prüfarten *</legend>
        {options.map(({ kind, open, total }) => (
          <label key={kind} className="app-accept-toggle">
            <Toggle
              label={inspectionKinds[kind]}
              name="kinds"
              value={kind}
              defaultChecked={current?.sourceId === sourceId && current.kinds.includes(kind)}
            />
            {inspectionKinds[kind]} · {total - open} von {total} geprüft
          </label>
        ))}
        {!options.length ? <p>Keine prüfbaren Punkte. Wählen Sie eine andere Übergabe.</p> : null}
      </fieldset>
      <p className="il-field-hint">
        Jeder gewählte Punkt braucht einen Befund. Negative und blockierte Prüfpunkte bleiben auch
        ausserhalb der Auswahl sichtbar.
      </p>
      <label className="app-accept-toggle">
        <Toggle label="Einzelentscheide zulassen" name="allowMajor" />
        Begründete Einzelentscheide für wesentliche Mängel zulassen
      </label>
      {current ? (
        <p>Eine neue Fassung hebt frühere Einzelentscheide für die nächste Abnahme auf.</p>
      ) : null}
    </>
  );
}

export function DecisionFields({
  selection,
  view,
  sourceId,
  select,
  preview,
}: {
  selection: Edit;
  view: AcceptanceView;
  sourceId: string;
  select: (id: string) => void;
  preview: AcceptanceView["coverage"] | undefined;
}) {
  const action = selection.action;
  const [note, setNote] = useState("");
  return (
    <>
      {"line" in selection ? (
        <div>
          <strong>{selection.line.item.title}</strong>
          <p>{description(selection.line.item)}</p>
          <p>{sourceName(view, selection.line.item.sourceId)}</p>
          {selection.line.latest ? <p>{selection.line.latest.note}</p> : null}
        </div>
      ) : (
        <Field
          name="sourceId"
          label="Prüfbasis"
          value={sourceId}
          onChange={(e) => select(e.target.value)}
          options={view.sources
            .filter((s) => s.projectId === view.projectId)
            .map((s) => ({ label: sourceName(view, s.id), value: s.id }))}
          required
        />
      )}
      {action === "approve" ? (
        <ApprovalFields view={view} coverage={preview ?? []} sourceId={sourceId} />
      ) : null}
      {action === "report" ? (
        <Field
          label="Mangel"
          name="title"
          required
          maxLength={180}
          placeholder="Betroffenes Gerät oder Bauteil"
        />
      ) : null}
      {selection.action === "assess" ? <LevelFields line={selection.line} view={view} /> : null}
      {action === "waive" ? (
        <p>
          {view.criteria?.reference} · Kriterien v{view.criteria?.version}. Dieser Entscheid lässt
          die Restarbeit offen.
        </p>
      ) : null}
      {action === "resolve" ? (
        <p>Bestätigen Sie die bestandene Nachprüfung. Die bisherigen Befunde bleiben im Verlauf.</p>
      ) : null}
      {action !== "approve" ? (
        <Field
          name="note"
          required
          maxLength={1200}
          label={
            action === "report"
              ? "Befund"
              : action === "ready"
                ? "Ausgeführte Arbeit"
                : action === "resolve"
                  ? "Nachweis der Nachprüfung"
                  : "Begründung"
          }
          value={note}
          onMultilineChange={setNote}
        />
      ) : null}
    </>
  );
}
