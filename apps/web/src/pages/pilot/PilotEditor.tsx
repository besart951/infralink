import { useState, useRef, useEffect } from "react";
import {
  PILOT_ROLES,
  PILOT_SOURCES,
  PILOT_CODE_PATTERN,
  PILOT_CHECKSUM_PATTERN,
  isEvidenceReference,
  pilotProblem,
  metricBreach,
  pilotReadiness,
  pilotState,
  PILOT_PROBLEMS as advice,
} from "@infralink/domain";
import { EvidenceFields, AssessmentFields } from "./EvidenceFields.tsx";
import type { ProofContext, PilotAction, PilotStep, PilotTarget } from "@infralink/domain";
import { Button, Field } from "../../design-system/index.ts";
import { PilotOpening } from "./PilotOpening.tsx";
import { PilotNote } from "./PilotNote.tsx";
import { roles, tasks, refHint } from "./pilot-labels.ts";
import type { PilotEdit } from "./pilot-labels.ts";
import { readPilotForm } from "./pilot-form.ts";

function ActionFields({
  edit,
  targets,
  errors,
}: {
  readonly errors: Readonly<Record<string, string | undefined>>;
  readonly edit: PilotEdit;
  readonly targets: ReadonlyArray<PilotTarget>;
}) {
  if (edit.kind === "start") {
    return <PilotOpening targets={targets} errors={errors} />;
  }
  return (
    <>
      {edit.kind === "conflict" ? (
        <>
          <p>
            Die betroffene Zuordnung bleibt erhalten. Dieser Eintrag hält den Lauf bis zur belegten
            Klärung und Wiederaufnahme an.
          </p>
          <div className="app-pilot-grid">
            <Field name="subject" label="Betroffene Anlage oder Angabe" required maxLength={500} />
            <Field name="current" label="Bisherige Zuordnung" required maxLength={500} />
            <Field
              name="incoming"
              error={errors.incoming}
              label="Neue Zuordnung laut Quelle"
              required
              maxLength={500}
            />
            <Field
              name="responsible"
              label="Zuständigkeit"
              defaultValue="ih"
              options={PILOT_ROLES.map((value) => ({ value, label: roles[value] }))}
            />
            <Field name="channel" label="Meldeweg" required maxLength={500} />
          </div>
        </>
      ) : edit.kind === "clarify" ? (
        <PilotNote label={"Ergebnis für Konflikt " + edit.conflict} name="result" />
      ) : (
        <>
          <p>
            {edit.kind === "resume"
              ? "Zuständige Stellen und Nachtest bestätigen."
              : edit.kind === "rollback"
                ? "Rückfallentscheid und letzten gültigen Stand dokumentieren. Die Datenbank bleibt unverändert."
                : "Abbruchentscheid und letzten gültigen Stand dokumentieren."}
          </p>
          <div className="app-pilot-grid">
            <Field name="basis" label="Gültiger Arbeitsstand" required maxLength={500} />
            <PilotNote name="reason" label="Begründung" />
            {edit.kind === "resume" ? (
              <Field
                name="retest"
                error={errors.retest}
                label="Nachtest"
                hint={refHint}
                required
                maxLength={120}
              />
            ) : null}
          </div>
        </>
      )}
      <Field
        name="reference"
        error={errors.reference}
        required
        label="Nachweisverweis"
        hint={refHint}
        maxLength={120}
      />
    </>
  );
}

type Props = {
  readonly context: ProofContext;
  readonly edit: PilotEdit;
  readonly entries: ReadonlyArray<PilotStep>;
  readonly disabled: boolean;
  readonly saving: boolean;
  readonly serverError: string;
  readonly save: (code: string, action: PilotAction) => void;
  readonly cancel: () => void;
  readonly change: () => void;
};
export function PilotEditor({
  context,
  edit,
  entries,
  disabled,
  saving,
  serverError,
  save,
  cancel,
  change,
}: Props) {
  const { start } = pilotState(entries);
  const { targets } = context;
  const [issue, setIssue] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; message: string }>();
  function mark(field: string, message: string = advice.REFERENCE) {
    setFieldError({ field, message });
  }
  const formNode = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (fieldError) {
      formNode.current?.querySelector<HTMLElement>('[name="' + fieldError.field + '"]')?.focus();
    }
  }, [fieldError]);
  return (
    <form
      ref={formNode}
      className="app-eng-stack"
      autoComplete="off"
      onChange={() => {
        setIssue("");
        setFieldError(undefined);
        change();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || saving) {
          return;
        }
        const form = new FormData(event.currentTarget);
        const action = readPilotForm(form, edit, targets, context.comparisons);
        const code = String(form.get("code") ?? "")
          .trim()
          .toUpperCase();
        if (!action) {
          setIssue("Bitte die Zuordnung und alle Zahlenangaben prüfen.");
          return;
        }
        if ("field" in action) {
          return mark(action.field, action.message);
        }
        if (action.kind === "start") {
          if (!PILOT_CODE_PATTERN.test(code)) {
            return mark(
              "code",
              "Mit einem Buchstaben oder einer Zahl beginnen und 2 bis 40 Zeichen aus A–Z, 0–9, - und _ verwenden.",
            );
          }
          if (action.until < action.from) {
            return mark("until", advice.PERIOD);
          }
          for (const source of PILOT_SOURCES) {
            if (!PILOT_CHECKSUM_PATTERN.test(action[source].checksum)) {
              return mark(
                source + ".checksum",
                "SHA-256-Prüfsumme mit 64 Zeichen aus 0–9 und a–f angeben.",
              );
            }
          }
          const refs = new Set<string>();
          for (const source of PILOT_SOURCES) {
            const reference = action[source].reference;
            if (!isEvidenceReference(reference)) {
              return mark(source + ".reference");
            }
            if (refs.has(reference)) {
              return mark(source + ".reference", advice.SOURCES);
            }
            refs.add(reference);
          }
          if (!isEvidenceReference(action.agreement)) {
            return mark("agreement");
          }
          for (const { role, reference } of action.contacts) {
            if (reference !== null ? !isEvidenceReference(reference) : action.mode === "pilot") {
              return mark("role." + role);
            }
          }
          if (!isEvidenceReference(action.restore)) {
            return mark("restore");
          }
        } else {
          if (action.kind === "conflict" && action.current === action.incoming) {
            return mark("incoming", advice.IDENTICAL);
          }
          if (action.kind === "resume" && !isEvidenceReference(action.retest)) {
            return mark("retest");
          }
          if (action.reference !== null && !isEvidenceReference(action.reference)) {
            return mark("reference");
          }
        }
        const issue = pilotProblem(entries, action, context);
        if (issue) {
          if (issue === "LIMIT" && action.kind === "evidence" && action.measurements) {
            const problem = metricBreach(action.measurements);
            if (problem) {
              return mark(problem.field, "Vorgabe · " + problem.expectation + ". " + advice.LIMIT);
            }
          }
          if (issue === "BLOCKED" && action.kind === "assessment") {
            const missing = action.areas.find((item) => item.vote !== "accepted");
            if (missing) {
              return mark(missing.area + ".vote", advice.BLOCKED);
            }
          }
          setIssue(advice[issue]);
          return;
        }
        save(code, action);
      }}
    >
      <fieldset className="app-eng-stack" disabled={saving}>
        <legend>{tasks[edit.kind]}</legend>
        {edit.kind === "evidence" && start ? (
          <EvidenceFields
            edit={edit}
            start={start}
            comparisons={context.comparisons}
            errors={fieldError ? { [fieldError.field]: fieldError.message } : {}}
          />
        ) : edit.kind === "assessment" ? (
          <AssessmentFields
            ready={pilotReadiness(entries, context).ready}
            errors={fieldError ? { [fieldError.field]: fieldError.message } : {}}
          />
        ) : (
          <ActionFields
            edit={edit}
            targets={targets}
            errors={fieldError ? { [fieldError.field]: fieldError.message } : {}}
          />
        )}
      </fieldset>
      <div role="alert" className="app-form-alert">
        {issue || serverError}
      </div>
      <div className="app-eng-actions">
        <Button type="submit" disabled={disabled || saving} variant="primary">
          {saving ? "Wird protokolliert …" : tasks[edit.kind]}
        </Button>
        <Button onClick={cancel} disabled={saving}>
          Abbrechen
        </Button>
        <span className="app-note">Der Entwurf bleibt nur in diesem Tab.</span>
      </div>
    </form>
  );
}
