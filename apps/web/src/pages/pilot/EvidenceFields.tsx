import { useState } from "react";
import {
  eligibleProofs,
  proofMatchesStatus,
  needsFollowUp,
  PILOT_VOTES,
  voteLabels,
  EVIDENCE_STATES,
  PILOT_AREAS,
  PILOT_REQUIREMENTS,
  PILOT_ROLES,
  PRIORITIES,
  pilotAreaLabels,
  proofStatuses,
} from "@infralink/domain";
import type { EvidenceState, GmsProof, PilotRole, PilotStart } from "@infralink/domain";
import { PilotNote } from "./PilotNote.tsx";
import { Field } from "../../design-system/index.ts";
import type { PilotEdit } from "./pilot-labels.ts";
import { refHint, roles } from "./pilot-labels.ts";
import { priorities } from "./Readiness.tsx";

const people = PILOT_ROLES.map((value) => ({ value, label: roles[value] }));
function Basis({ role }: { readonly role: PilotRole }) {
  return (
    <>
      <Field label="Datenstand" name="basis" required maxLength={500} />
      <Field label="Zuständigkeit" options={people} defaultValue={role} name="responsible" />
    </>
  );
}

type EvidenceProps = {
  readonly errors?: Readonly<Record<string, string | undefined>>;
  readonly edit: Extract<PilotEdit, { kind: "evidence" }>;
  readonly start: PilotStart;
  readonly comparisons: ReadonlyArray<GmsProof>;
};
const loadFields = {
  objects: "Objekte im Lastprojekt",
  controllers: "Controller im Lastprojekt",
  listMs: "Langsamste Listenabfrage in ms",
  createMs: "Anlegen in ms",
  exportMs: "B5-Export in ms",
  importMs: "B5-Import in ms",
  liveMs: "Live-Anzeige in ms",
};
const recoveryFields = {
  lossSeconds: "Datenverlust in Sekunden",
  serviceSeconds: "Vollständiger Wiederanlauf in Sekunden",
};

export function EvidenceFields({ edit, start, comparisons, errors = {} }: EvidenceProps) {
  const { previous, check } = edit;
  const spec = PILOT_REQUIREMENTS[check];
  const [status, setStatus] = useState<EvidenceState>("open");
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [measured, setMeasured] = useState(false);
  const passing = status === "local" || status === "external";
  const chooseComparison = check === "gms" && passing;
  const proofs = chooseComparison
    ? eligibleProofs(start, comparisons).filter((proof) => proofMatchesStatus(proof, status))
    : [];
  const metrics = check === "load" ? loadFields : check === "recovery" ? recoveryFields : null;
  const next = needsFollowUp(check, status);
  return (
    <>
      <strong>{spec.label}</strong>
      {previous ? (
        <div>
          <p>
            Nachtest zu Eintrag {previous.version} · {proofStatuses[previous.action.state]}
          </p>
          <p>
            {previous.action.result} · {previous.action.next ?? previous.action.basis}
          </p>
        </div>
      ) : null}
      <div className="app-pilot-grid">
        <Field
          label="Prüfstatus"
          name="state"
          value={status}
          options={EVIDENCE_STATES.filter(
            (state) => state !== "external" || start.mode === "pilot",
          ).map((value) => ({ value, label: proofStatuses[value] }))}
          onChange={(e) => {
            setStatus(EVIDENCE_STATES.find((value) => value === e.currentTarget.value) ?? "open");
            if (passing) {
              setMeasured(Object.values(values).some((value) => value !== ""));
            }
          }}
          hint={
            spec.external
              ? "Für die Gesamtbewertung ist eine externe Bestätigung nötig."
              : "Ein nachvollziehbarer lokaler Test genügt für diese Voraussetzung."
          }
        />
        <Basis role={previous?.action.responsible ?? spec.responsible} />
      </div>
      {chooseComparison ? (
        <Field
          name="comparison"
          key={status}
          label="Protokollierter Vergleich von AAA"
          required
          options={[
            { value: "", label: "Vergleich wählen" },
            ...proofs.map((item) => ({
              value: item.id,
              label:
                "Lieferung " +
                item.deliveryVersion +
                " · Vergleich " +
                item.version +
                " · " +
                item.reference,
            })),
          ]}
          hint={
            !proofs.length
              ? "Es fehlt ein passender Vergleich. Bei AAA unter «EDE-Lieferungen» zuerst einen Rückauszug prüfen und protokollieren."
              : "Der gewählte Vergleich liefert die Nachweiskennung."
          }
        />
      ) : (
        <Field
          name="reference"
          error={errors.reference}
          label="Nachweisverweis"
          required={status !== "open"}
          hint={refHint}
          maxLength={120}
        />
      )}
      {metrics && status === "failed" ? (
        <label>
          <input
            type="checkbox"
            name="measured"
            checked={measured}
            onChange={(e) => setMeasured(e.currentTarget.checked)}
          />{" "}
          Messwerte vollständig vorhanden
        </label>
      ) : null}
      {metrics && (passing || (status === "failed" && measured)) ? (
        <>
          <p>
            {check === "load"
              ? "Grenzen in ms für 20’000 Objekte in der Liste und 2’000 beim Import und Export. Liste und Live unter 1’000, Anlegen unter 2’000, Export unter 30’000, Import unter 60’000."
              : "Ab Ausfall bis Anwendung, Anmeldung, Rollen, Revisionen und Exporte funktionieren. Höchstens 86’400 s Datenverlust und 28’800 s bis zur Rückkehr des Dienstes."}
          </p>
          <div className="app-pilot-grid">
            {Object.entries(metrics).map(([name, label]) => (
              <Field
                key={name}
                name={name}
                label={label}
                value={values[name] ?? ""}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setValues((previous) => ({ ...previous, [name]: value }));
                }}
                error={errors[name]}
                inputMode={name === "objects" || name === "controllers" ? "numeric" : "decimal"}
                required
                maxLength={15}
              />
            ))}
          </div>
        </>
      ) : null}
      <PilotNote name="result" label="Ergebnis und Beobachtung" />
      <PilotNote name="next" label="Offene Arbeit oder Nachtest" required={next} />
    </>
  );
}

const topics = {
  b5: "B5 als unabhängige Kontrolle",
  plants: "Anlagedatenbank bleibt führend",
  macros: "XLSX genügt. Bearbeitung und Stempel in InfraLink.",
};
export function AssessmentFields({
  ready,
  errors = {},
}: {
  readonly ready: boolean;
  readonly errors?: Readonly<Record<string, string | undefined>>;
}) {
  return (
    <>
      <p>
        {ready
          ? "Alle Pflichtbelege sind vorhanden. Für eine positive Bewertung alle drei Bereiche bestätigen."
          : "Positive Bewertung gesperrt. Die offenen Punkte und den Entscheid zum Aufschub festhalten."}
      </p>
      <div className="app-pilot-grid">
        <Basis role="mte" />
        <Field
          name="reference"
          error={errors.reference}
          label="Entscheidverweis"
          required
          hint={refHint}
          maxLength={120}
        />
        <PilotNote name="reason" label="Begründung" />
        <PilotNote name="fallback" label="Rückfallkriterien und Verantwortung" />
      </div>
      {PILOT_AREAS.map((key) => (
        <fieldset key={key} className="app-fieldset app-eng-stack">
          <legend>{pilotAreaLabels[key]}</legend>
          <p>{topics[key]}</p>
          <div className="app-pilot-grid">
            <Field
              name={key + ".vote"}
              label={"Entscheid · " + pilotAreaLabels[key]}
              options={PILOT_VOTES.map((value) => ({ value, label: voteLabels[value] }))}
              defaultValue="open"
              error={errors[key + ".vote"]}
            />
            <PilotNote name={key + ".scope"} label="Umfang des Entscheids" />
            <PilotNote name={key + ".excel"} label="Verbleibende Excel-Nutzung" />
            <PilotNote
              name={key + ".task"}
              label="Offene Arbeiten"

              placeholder="Keine oder konkrete Aufgabe"
            />
            <Field
              name={key + ".responsible"}
              label="Zuständigkeit"
              options={people}
              defaultValue={key === "plants" ? "ih" : "mte"}
            />
            <Field
              name={key + ".priority"}
              label="Priorität"
              options={PRIORITIES.map((value) => ({ value, label: priorities[value] }))}
              defaultValue="normal"
            />
            <Field name={key + ".due"} label="Termin" type="date" />
          </div>
        </fieldset>
      ))}
      <label>
        <input type="checkbox" name="positive" disabled={!ready} /> Gesamtbewertung positiv
        festhalten
      </label>
      <p>
        Ohne Bestätigung bleibt die Bewertung zurückgestellt. Es erfolgt keine Produktivumstellung.
      </p>
    </>
  );
}
