import { useId } from "react";
import {
  requiresInspectionNote,
  INSPECTION_OUTCOMES,
  inspectionKinds,
  inspectionStates,
} from "@infralink/domain";
import type { InspectionEntry, InspectionItem } from "@infralink/domain";
import type { Protocol } from "../../api/inspection-queries.ts";
import { Button, Field, Tag } from "../../design-system/index.ts";
import type { Draft } from "./inspection-drafts.ts";
import { PhotoInput, ProofPhoto } from "./ProofPhoto.tsx";
export function when(at: string) {
  return new Date(at).toLocaleString("de-CH");
}
type Props = {
  scope: Protocol;
  item: InspectionItem;
  visits: Array<InspectionEntry>;
  draft: Draft | undefined;
  open: boolean;
  toggle: () => void;
  change: (value: Draft | undefined) => void;
  editable: boolean;
  busy: boolean;
  validate: boolean;
  processing: (value: boolean) => void;
};
export function InspectionRow({
  scope,
  item,
  visits,
  draft,
  open,
  toggle,
  change,
  editable,
  busy,
  processing,
  validate,
}: Props) {
  const id = useId();
  const latest = visits.at(-1);
  const value = draft ?? {
    item,
    previous: latest?.version ?? 0,
    outcome: "",
    note: "",
    jpeg: null,
  };
  function patch(fields: Partial<Draft>) {
    const next = { ...value, ...fields };
    change(!next.outcome && !next.note && !next.jpeg ? undefined : next);
  }
  const state = draft?.outcome || latest?.outcome || "open";
  const reason = !!value.outcome && requiresInspectionNote(value.outcome);
  const missingOutcome = validate && !!draft && !value.outcome;
  const missingNote = validate && reason && !value.note.trim();
  return (
    <li data-dirty={!!draft} data-active={open}>
      <Button
        variant="ghost"
        className="app-inspect-open"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
        disabled={busy}
      >
        <span className="app-inspect-kind">{inspectionKinds[item.kind]}</span>
        <span className="app-inspect-label">{item.label}</span>
        <span className="app-inspect-result" data-state={state}>
          {draft ? "Entwurf · " : ""}
          {draft && !draft.outcome ? "Ergebnis offen" : inspectionStates[state]}
        </span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </Button>
      {open ? (
        <div className="app-eng-stack app-inspect-detail" id={id}>
          <p>{item.detail}</p>
          {item.expected !== null ? (
            <p>
              <strong>Erwartet</strong> · {item.expected}
            </p>
          ) : null}
          {visits.length ? (
            <div className="app-inspect-history">
              <strong>Verlauf</strong>
              <ol>
                {visits.map((v) => (
                  <li key={v.version}>
                    <div className="app-eng-actions">
                      <Tag>v{v.version}</Tag>
                      <strong>{inspectionStates[v.outcome]}</strong>{" "}
                      <span>
                        {v.author} · <time dateTime={v.at}>{when(v.at)}</time>
                      </span>
                      {v.photoId ? (
                        <ProofPhoto
                          scope={scope}
                          id={v.photoId}
                          label={item.label + " · v" + v.version}
                        />
                      ) : null}
                    </div>
                    {v.note ? <p>{v.note}</p> : null}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {editable ? (
            <fieldset disabled={busy} className="app-eng-stack">
              <legend>{latest ? "Nachprüfung" : "Prüfung vor Ort"}</legend>
              <div className="app-inspect-choices">
                {INSPECTION_OUTCOMES.map((o) => (
                  <label key={o}>
                    <input
                      type="radio"
                      name={id + "-outcome"}
                      checked={o === value.outcome}
                      onChange={() => patch({ outcome: o })}
                      aria-invalid={missingOutcome || undefined}
                      aria-describedby={missingOutcome ? id + "-error" : undefined}
                      value={o}
                    />
                    {inspectionStates[o]}
                  </label>
                ))}
              </div>
              {missingOutcome ? (
                <span className="il-field-error" id={id + "-error"}>
                  Wählen Sie ein Ergebnis für diese Prüfung.
                </span>
              ) : null}
              <Field
                label="Kommentar"
                {...(missingNote ? { error: "Begründen Sie den Befund im Kommentar." } : undefined)}
                dirty={!!value.note}
                required={reason}
                value={value.note}
                maxLength={1200}
                placeholder={reason ? "Grund und Beobachtung vor Ort" : "Beobachtungen vor Ort"}
                onMultilineChange={(note) => patch({ note })}
              />
              <PhotoInput
                jpeg={value.jpeg}
                onChange={(jpeg) => patch({ jpeg })}
                busy={processing}
              />
              {draft ? (
                <div>
                  <Button onClick={() => change(undefined)}>Eingabe zurücksetzen</Button>
                </div>
              ) : null}
            </fieldset>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
