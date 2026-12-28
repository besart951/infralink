import type { ComparisonMode } from "./gms.ts";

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
  | PilotEvidence
  | Assessment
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

export const CHECKS = [
  "plants",
  "inventory",
  "roundtrip",
  "format",
  "load",
  "specification",
  "gms",
  "acceptance",
  "deployment",
  "recovery",
  "monitoring",
  "security",
] as const;
export type PilotCheck = (typeof CHECKS)[number];
export const EVIDENCE_STATES = ["open", "local", "external", "failed"] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];
export const PILOT_AREAS = ["b5", "plants", "macros"] as const;
export type PilotArea = (typeof PILOT_AREAS)[number];
export const PRIORITIES = ["high", "normal", "low"] as const;
export const PILOT_REQUIREMENTS = {
  plants: { label: "T-01 · Anlagedatenbank", responsible: "ih", external: false },
  inventory: { label: "T-02 · B5-Bestand", responsible: "control", external: false },
  roundtrip: { label: "T-03 · B5-Rückvergleich", responsible: "control", external: false },
  format: { label: "Format und Excel-Übergabe", responsible: "mte", external: false },
  load: { label: "T-11 · Leistung", responsible: "operations", external: false },
  specification: { label: "OP-02 · Zielvorgabe GMS", responsible: "integrator", external: true },
  gms: { label: "T-12 · Import von AAA im Ziel-GMS", responsible: "integrator", external: true },
  acceptance: { label: "Fachliche Abnahme des Pilotprojekts", responsible: "mte", external: true },
  deployment: { label: "Bereitstellung", responsible: "operations", external: true },
  recovery: { label: "Sicherung und Wiederanlauf", responsible: "operations", external: true },
  monitoring: { label: "Überwachung", responsible: "operations", external: true },
  security: { label: "Sicherheitsprüfung", responsible: "operations", external: true },
} satisfies Record<PilotCheck, { label: string; responsible: PilotRole; external: boolean }>;

export type LoadMeasurement = {
  readonly kind: "load";
  readonly objects: number;
  readonly controllers: number;
  readonly listMs: number;
  readonly createMs: number;
  readonly exportMs: number;
  readonly importMs: number;
  readonly liveMs: number;
};
export type RecoveryMeasurement = {
  readonly kind: "recovery";
  readonly lossSeconds: number;
  readonly serviceSeconds: number;
};
export type GmsProof = {
  readonly id: string;
  readonly controllerId: string;
  readonly name: string;
  readonly deviceInstance: number;
  readonly deliveryVersion: number;
  readonly version: number;
  readonly mode: ComparisonMode;
  readonly reference: string;
  readonly ok: boolean;
};
export type PilotEvidence = {
  readonly kind: "evidence";
  readonly check: PilotCheck;
  readonly state: EvidenceState;
  readonly responsible: PilotRole;
  readonly basis: string;
  readonly reference: string | null;
  readonly result: string;
  readonly follows: number | null;
  readonly next: string | null;
  readonly measurements: LoadMeasurement | RecoveryMeasurement | null;
  readonly comparisonId: string | null;
};
export const PILOT_VOTES = ["open", "accepted", "rejected"] as const;
export const voteLabels = {
  open: "Offen",
  accepted: "Zugestimmt",
  rejected: "Abgelehnt",
} satisfies Record<(typeof PILOT_VOTES)[number], string>;
export type AreaDecision = {
  readonly area: PilotArea;
  readonly vote: (typeof PILOT_VOTES)[number];
  readonly scope: string;
  readonly excel: string;
  readonly task: string;
  readonly responsible: PilotRole;
  readonly priority: (typeof PRIORITIES)[number];
  readonly due: string | null;
};
export type Assessment = {
  readonly kind: "assessment";
  readonly positive: boolean;
  readonly reference: string;
  readonly basis: string;
  readonly reason: string;
  readonly responsible: PilotRole;
  readonly fallback: string;
  readonly areas: ReadonlyArray<AreaDecision>;
};
export const proofStatuses = {
  open: "Offen",
  local: "Lokal geprüft",
  external: "Extern bestätigt",
  failed: "Nicht bestanden",
} satisfies Record<EvidenceState, string>;
export const pilotAreaLabels = {
  b5: "B5-Objektliste",
  plants: "Stammdaten",
  macros: "Makros und XLSM",
} satisfies Record<PilotArea, string>;
export type ProofContext = {
  readonly targets: ReadonlyArray<PilotTarget>;
  readonly comparisons: ReadonlyArray<GmsProof>;
};
