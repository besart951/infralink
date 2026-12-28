import { isEvidenceReference } from "./evidence.ts";
import { assertNever } from "./values.ts";

import type {
  PilotAction,
  PilotStart,
  PilotStep,
  PilotStatus,
  ProofContext,
} from "./pilot-types.ts";
import { PILOT_ROLES, PILOT_SOURCES } from "./pilot-types.ts";
import { assessmentProblem, evidenceProblem, gradePilot } from "./pilot-readiness.ts";
type PilotConflict = Extract<PilotAction, { kind: "conflict" }>;
export function pilotReadiness(entries: ReadonlyArray<PilotStep>, context: ProofContext) {
  const { start, status } = pilotState(entries);
  return gradePilot(entries, start, status, context);
}

/** FA-826 · Aufeinanderfolgende Einträge genau eines Laufs. Klären allein setzt ihn nicht fort. */
export function pilotState(entries: ReadonlyArray<PilotStep>) {
  const pending = new Map<number, { version: number; action: PilotConflict }>();
  let status: PilotStatus = "running";
  let start: PilotStart | undefined;
  for (const { version, action } of entries) {
    switch (action.kind) {
      case "start":
        start = action;
        break;
      case "evidence":
      case "assessment":
        break;
      case "conflict":
        pending.set(version, { version, action });
        if (status === "running") {
          status = "paused";
        }
        break;
      case "clarify":
        pending.delete(action.conflict);
        break;
      case "stop":
        status = "paused";
        break;
      case "rollback":
        status = "rollback";
        break;
      case "resume":
        status = "running";
        break;
      default:
        assertNever(action);
    }
  }
  return { start, status, pending: [...pending.values()], version: entries.at(-1)?.version ?? 0 };
}
function opening(start: PilotStart) {
  if (start.from > start.until) {
    return "PERIOD";
  }
  if (!start.target.controllers.length) {
    return "EMPTY";
  }
  if (
    !isEvidenceReference(start.agreement) ||
    !isEvidenceReference(start.restore) ||
    !PILOT_SOURCES.every((key) => isEvidenceReference(start[key].reference))
  ) {
    return "REFERENCE";
  }
  if (new Set(PILOT_SOURCES.map((key) => start[key].reference)).size !== PILOT_SOURCES.length) {
    return "SOURCES";
  }
  if (
    start.contacts.length !== PILOT_ROLES.length ||
    !PILOT_ROLES.every((role) => start.contacts.some((item) => role === item.role))
  ) {
    return "CONTACTS";
  }
  if (
    start.contacts.some(({ reference }) =>
      reference === null ? start.mode !== "local" : !isEvidenceReference(reference),
    )
  ) {
    return "CONTACTS";
  }
  if (start.authorized !== (start.mode === "pilot")) {
    return "AUTHORIZATION";
  }
  return undefined;
}

/** FA-826 · Keine Umetikettierung eines Testlaufs. Jede Entscheidung bleibt nachvollziehbar. */
export function pilotProblem(
  entries: ReadonlyArray<PilotStep>,
  action: PilotAction,
  context: ProofContext = { targets: [], comparisons: [] },
) {
  const { start, status, pending } = pilotState(entries);
  if (action.kind === "start") {
    return start ? "STARTED" : opening(action);
  }
  if (!start) {
    return "MISSING";
  }
  if (action.kind === "evidence") {
    return evidenceProblem(entries, start, action, context);
  }
  if (action.kind === "assessment") {
    return assessmentProblem(action, gradePilot(entries, start, status, context).ready);
  }
  if (!isEvidenceReference(action.reference)) {
    return "REFERENCE";
  }
  switch (action.kind) {
    case "conflict":
      return action.current === action.incoming ? "IDENTICAL" : undefined;
    case "clarify":
      return pending.some((issue) => issue.version === action.conflict) ? undefined : "CONFLICT";
    case "resume":
      if (!isEvidenceReference(action.retest)) {
        return "REFERENCE";
      }
      if (pending.length > 0) {
        return "PENDING";
      }
      return status === "running" ? "RUNNING" : undefined;
    case "stop":
      return status !== "running" ? "PAUSED" : undefined;
    case "rollback":
      return status === "rollback" ? "ROLLED_BACK" : undefined;
    default:
      return assertNever(action);
  }
}
export type PilotProblem = NonNullable<ReturnType<typeof pilotProblem>>;
export const PILOT_PROBLEMS = {
  FOLLOW_UP: "Den Nachtest mit dem letzten Versuch derselben Voraussetzung verbinden.",
  GMS_PROOF:
    "Für AAA den passenden aktuellen Vergleich der freigegebenen Lieferung mit derselben Nachweiskennung wählen.",
  LIMIT:
    "Die Messwerte verfehlen das Ziel. Als «Nicht bestanden» erfassen und einen Nachtest angeben.",
  MEASUREMENTS: "Die zur Voraussetzung gehörenden Messwerte vollständig eintragen.",
  BLOCKED:
    "Eine positive Bewertung erfordert einen aktiven echten Pilot, alle Pflichtbelege und drei bestätigte Einzelentscheide.",
  AREAS: "B5, Stammdaten und Makros je einmal beurteilen.",
  SIMULATION: "Eine lokale Probe kann keine externe Bestätigung erhalten.",
  NEXT: "Offene Arbeit oder nächsten Test angeben.",
  PAUSED: "Dieser Lauf ist bereits angehalten.",
  ROLLED_BACK: "Der Rückfall ist bereits festgehalten.",
  SOURCES: "Für Anlagedatenbank, B5 und Kontrollkopie je eine eigene Kennung angeben.",
  PERIOD: "Das Ende des Zeitraums liegt vor dem Beginn.",
  EMPTY: "Zum Schrank fehlt eine SPS. Bitte zuerst die Projektzuordnung prüfen.",
  CONTACTS:
    "Jede Zuständigkeit genau einmal angeben. Im echten Pilot für jede Rolle einen geschützten Nachweisverweis eintragen.",
  REFERENCE:
    "Bitte die Kennung in der geschützten Ablage angeben, ohne URL, Leerzeichen oder Zugangsangaben.",
  STARTED:
    "Diese Kennung hat bereits einen Auftrag. Für eine andere Grundlage eine neue Kennung wählen.",
  MISSING: "Bitte zuerst den Pilotauftrag anlegen.",
  IDENTICAL: "Die beiden angegebenen Zuordnungen stimmen überein.",
  CONFLICT: "Der gewählte Konflikt ist nicht mehr offen.",
  PENDING: "Zuerst alle Zuordnungskonflikte klären und die Nachweise festhalten.",
  RUNNING: "Der Lauf ist bereits aktiv.",
  AUTHORIZATION: "Bei einem echten Pilot den Auftrag und die bestätigten Zuständigkeiten belegen.",
} satisfies Record<PilotProblem, string>;
