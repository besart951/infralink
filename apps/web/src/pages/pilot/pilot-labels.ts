import type {
  PilotEvidence,
  PilotCheck,
  PilotAction,
  PilotMode,
  PilotRole,
  PilotSource,
  PilotStatus,
} from "@infralink/domain";

export const roles = {
  lead: "Pilotleitung",
  deputy: "Stellvertretung",
  stop: "Abbruchentscheid",
  fallback: "Rückfallentscheid",
  mte: "Bauherrschaft / MTE",
  ih: "IH-Koordination",
  master: "Anlagedatenbank",
  planner: "Planung Phase 3",
  contractor: "Ausführung Phase 5",
  control: "Unabhängige Excel-Kontrolle",
  integrator: "GMS-Integrator",
  operations: "Betrieb und Wiederherstellung",
} satisfies Record<PilotRole, string>;
export const modes = { local: "Lokale Probe", pilot: "Echter Pilot" } satisfies Record<
  PilotMode,
  string
>;
export const states = {
  running: "Aktiv",
  paused: "Angehalten",
  rollback: "Rückfall",
} satisfies Record<PilotStatus, string>;
export const sources = {
  plants: "Anlagen aktiv",
  b5: "B5",
  control: "Kontrollkopie",
} satisfies Record<PilotSource, string>;
export const tasks = {
  evidence: "Prüfung festhalten",
  assessment: "Gesamtbewertung festhalten",
  start: "Auftrag anlegen",
  conflict: "Konflikt melden",
  clarify: "Konflikt klären",
  stop: "Lauf anhalten",
  rollback: "Rückfall festhalten",
  resume: "Wiederaufnehmen",
} satisfies Record<PilotAction["kind"], string>;

export type PilotEdit =
  | { kind: "clarify"; conflict: number }
  | { kind: "assessment" }
  | {
      kind: "evidence";
      check: PilotCheck;
      previous: { readonly version: number; readonly action: PilotEvidence } | undefined;
    }
  | { kind: Exclude<PilotAction["kind"], "clarify" | "assessment" | "evidence"> };
export const refHint = "Kennung in der geschützten Ablage, ohne Link oder Zugangsdaten.";
export const at = (value: string) => new Date(value).toLocaleString("de-CH");
