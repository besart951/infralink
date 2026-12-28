import { isEvidenceReference } from "./evidence.ts";
import { assertNever } from "./values.ts";

export const PILOT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
export const PILOT_CHECKSUM_PATTERN = /^[0-9a-f]{64}$/;
export const PILOT_ROLES = [
  "lead",
  "deputy",
  "stop",
  "fallback",
  "mte",
  "ih",
  "master",
  "planner",
  "contractor",
  "control",
  "integrator",
  "operations",
] as const;
export type PilotRole = (typeof PILOT_ROLES)[number];
export const PILOT_MODES = ["local", "pilot"] as const;
export type PilotMode = (typeof PILOT_MODES)[number];
export const PILOT_SOURCES = ["plants", "b5", "control"] as const;
export type PilotSource = (typeof PILOT_SOURCES)[number];
export type PilotTarget = {
  readonly cabinetId: string;
  readonly cabinetNumber: string;
  readonly controllers: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly deviceInstance: number;
  }>;
};
export type PilotDocument = {
  readonly revision: string;
  readonly date: string;
  readonly checksum: string;
  readonly reference: string;
};
export type PilotStart = Readonly<Record<PilotSource, PilotDocument>> & {
  readonly kind: "start";
  readonly mode: PilotMode;
  readonly authorized: boolean;
  readonly target: PilotTarget;
  readonly from: string;
  readonly until: string;
  readonly environment: string;
  readonly agreement: string;
  readonly software: string;
  readonly catalog: string;
  readonly scope: string;
  readonly exceptions: string;
  readonly approved: string;
  readonly restore: string;
  readonly stopCriteria: string;
  readonly fallback: string;
  readonly contacts: ReadonlyArray<{ readonly role: PilotRole; readonly reference: string | null }>;
};
type PilotConflict = {
  readonly kind: "conflict";
  readonly subject: string;
  readonly current: string;
  readonly incoming: string;
  readonly responsible: PilotRole;
  readonly channel: string;
  readonly reference: string;
};
type PilotDecision = {
  readonly basis: string;
  readonly reason: string;
  readonly reference: string;
};
export type PilotAction =
  | PilotStart
  | PilotConflict
  | {
      readonly kind: "clarify";
      readonly conflict: number;
      readonly result: string;
      readonly reference: string;
    }
  | (PilotDecision & { readonly kind: "stop" })
  | (PilotDecision & { readonly kind: "rollback" })
  | (PilotDecision & { readonly kind: "resume"; readonly retest: string });

export type PilotStep = { readonly version: number; readonly action: PilotAction };
export const PILOT_STATUSES = ["running", "paused", "rollback"] as const;
export type PilotStatus = (typeof PILOT_STATUSES)[number];

/** T-35 · Das beim Start angezeigte Blatt muss noch zum gewählten Schrank gehören. */
export function samePilotTarget(a: PilotTarget, b: PilotTarget) {
  return (
    a.cabinetId === b.cabinetId &&
    a.cabinetNumber === b.cabinetNumber &&
    a.controllers.length === b.controllers.length &&
    a.controllers.every((item, i) => {
      const other = b.controllers[i];
      return (
        item.id === other?.id &&
        item.name === other.name &&
        item.deviceInstance === other.deviceInstance
      );
    })
  );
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
export function pilotProblem(entries: ReadonlyArray<PilotStep>, action: PilotAction) {
  const { start, status, pending } = pilotState(entries);
  if (action.kind === "start") {
    return start ? "STARTED" : opening(action);
  }
  if (!start) {
    return "MISSING";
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
