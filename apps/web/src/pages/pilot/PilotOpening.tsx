import { useState } from "react";
import { PILOT_MODES, PILOT_ROLES, PILOT_SOURCES } from "@infralink/domain";
import type { PilotMode, PilotSource, PilotTarget } from "@infralink/domain";
import { Field } from "../../design-system/index.ts";
import { PilotNote } from "./PilotNote.tsx";
import { roles, modes, sources, refHint } from "./pilot-labels.ts";

type Problems = Readonly<Record<string, string | undefined>>;
function DocumentFields({
  source,
  errors,
}: {
  readonly source: PilotSource;
  readonly errors: Problems;
}) {
  const name = sources[source];
  return (
    <fieldset className="app-fieldset app-eng-stack">
      <legend>{name}</legend>
      <div className="app-pilot-grid">
        <Field label={"Stand · " + name} name={source + ".revision"} maxLength={500} required />
        <Field label={"Datum · " + name} name={source + ".date"} type="date" required />
        <Field
          label={"Nachweis · " + name}
          name={source + ".reference"}
          error={errors[source + ".reference"]}
          maxLength={120}
          required
        />
      </div>
      <Field
        label={"SHA-256 · " + name}
        name={source + ".checksum"}
        error={errors[source + ".checksum"]}
        mono
        maxLength={64}
        required
      />
    </fieldset>
  );
}

/** Nur Kennungen erfassen. Weder die Arbeitsmappe noch die Sicherung hier hochladen. */
export function PilotOpening({
  targets,
  errors = {},
}: {
  readonly targets: ReadonlyArray<PilotTarget>;
  readonly errors?: Problems;
}) {
  const [mode, setMode] = useState<PilotMode>("local");
  const [id, setId] = useState(targets[0]?.cabinetId);
  const target = targets.find((value) => value.cabinetId === id);
  return (
    <>
      <div className="app-pilot-grid">
        <Field
          name="code"
          error={errors.code}
          label="Pilotkennung"
          required
          maxLength={40}
          hint="2 bis 40 Zeichen aus A–Z, 0–9, - und _."
        />
        <Field
          name="mode"
          label="Art des Laufs"
          options={PILOT_MODES.map((value) => ({ value, label: modes[value] }))}
          value={mode}
          onChange={(e) =>
            setMode(PILOT_MODES.find((item) => item === e.currentTarget.value) ?? "local")
          }
        />
        <Field
          name="cabinet"
          label="Schaltschrank"
          options={targets.map((item) => ({ value: item.cabinetId, label: item.cabinetNumber }))}
          value={id}
          onChange={(e) => setId(e.currentTarget.value)}
          required
        />
      </div>
      <p>
        <strong>Enthaltene SPS</strong> ·{" "}
        {target?.controllers.map((item) => item.name + " · " + item.deviceInstance).join(" / ")}
      </p>
      <div className="app-pilot-grid">
        <Field name="from" label="Beginn" type="date" required />
        <Field name="until" error={errors.until} label="Ende" type="date" required />
        <Field name="environment" label="Umgebung" required maxLength={500} />
        <Field name="software" label="Softwarestand" required maxLength={500} />
        <Field name="catalog" label="Katalogversion" required maxLength={500} />
      </div>
      <div className="app-pilot-grid">
        <PilotNote name="scope" label="Umfang und Varianten" />
        <PilotNote
          name="exceptions"
          label="Ausnahmen"

          placeholder="Keine oder Umfang der Ausnahme"
        />
      </div>
      <p>
        Die Anlagedatenbank bleibt führend. B5 und Kontrollkopie getrennt belegen. Nur Kennungen der
        geschützten Ablage und SHA-256 mit 64 Zeichen angeben.
      </p>
      {PILOT_SOURCES.map((source) => (
        <DocumentFields key={source} source={source} errors={errors} />
      ))}
      <fieldset className="app-fieldset app-eng-stack">
        <legend>Verantwortlichkeiten</legend>
        <Field
          name="agreement"
          error={errors.agreement}
          label="Meldewege und Korrekturfreigaben"
          hint="Geschützte Kennung der Vereinbarung mit IH und MTE je Stammdatenbereich."
          required
          maxLength={120}
        />
        <p>
          {mode === "local"
            ? "Leere Felder stehen für Testrollen. Dieser Lauf bleibt eine lokale Probe."
            : "Für jede Rolle eine bestätigte Zuständigkeit belegen."}{" "}
          {refHint}
        </p>
        <div className="app-pilot-grid">
          {PILOT_ROLES.map((role) => (
            <Field
              key={role}
              name={"role." + role}
              error={errors["role." + role]}
              label={roles[role]}
              required={mode === "pilot"}
              placeholder={mode === "local" ? "Testrolle" : "Verweis"}
              maxLength={120}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="app-fieldset app-eng-stack">
        <legend>Abbruch und Rückfall</legend>
        <div className="app-pilot-grid">
          <PilotNote name="approved" label="Gültiger Arbeitsstand" />
          <Field
            name="restore"
            error={errors.restore}
            label="Geprüfter Wiederherstellungspunkt"
            hint={refHint}
            maxLength={120}
            required
          />
          <PilotNote name="stopCriteria" label="Abbruchkriterien" />
          <PilotNote name="fallback" label="Rückfallweg" />
        </div>
      </fieldset>
      {mode === "pilot" ? (
        <label>
          <input type="checkbox" name="authorized" required /> Echter Pilotauftrag liegt vor. Die
          Zuständigkeiten sind bestätigt.
        </label>
      ) : null}
    </>
  );
}
