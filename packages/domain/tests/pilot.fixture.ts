import { PILOT_ROLES, PILOT_REQUIREMENTS, PILOT_AREAS } from "../src/index.ts";
import type {
  PilotAction,
  PilotStart,
  PilotEvidence,
  Assessment,
  PilotCheck,
  GmsProof,
  LoadMeasurement,
  RecoveryMeasurement,
} from "../src/index.ts";

export const target = {
  cabinetId: "ad820f52-a163-4cab-ba69-b84da02164e9",
  cabinetNumber: "228 1111 00",
  controllers: [
    { id: "ad820f52-a163-4cab-ba69-b84da02164e8", name: "AAA", deviceInstance: 1_500_228 },
  ],
};
export const source = {
  revision: "2.2.3",
  date: "2026-12-21",
  checksum: "a".repeat(64),
  reference: "Probe/Anlagen",
};
export const start: PilotStart = {
  kind: "start",
  mode: "local",
  authorized: false,
  target,
  from: "2026-12-21",
  until: "2026-12-30",
  environment: "Isolierte Testumgebung",
  agreement: "Probe/Meldewege",
  software: "6e86d41",
  catalog: "2.2.3",
  scope: "Alle SPS mit Varianten",
  exceptions: "Keine",
  plants: source,
  b5: { ...source, reference: "Probe/B5", checksum: "b".repeat(64) },
  control: { ...source, reference: "Probe/Kontrolle", checksum: "c".repeat(64) },
  approved: "Rev. A",
  restore: "Probe/Sicherung",
  stopCriteria: "Falsche Rechte",
  fallback: "Letzte Revision prüfen",
  contacts: PILOT_ROLES.map((role) => ({ role, reference: null })),
};
export const conflict = {
  kind: "conflict",
  subject: "228 2111",
  current: "228 1111 00",
  incoming: "228 4611 00",
  responsible: "ih",
  channel: "IH-Koordination",
  reference: "Probe/Konflikt",
} satisfies PilotAction;
export const clarify = {
  kind: "clarify",
  conflict: 2,
  result: "Quelle korrigiert",
  reference: "Probe/IH",
} satisfies PilotAction;
export const resume = {
  kind: "resume",
  basis: "Rev. A",
  reason: "Nachtest bestanden",
  reference: "Probe/Bestätigung",
  retest: "Probe/Nachtest",
} satisfies PilotAction;

export const authorizedPilot: PilotStart = {
  ...start,
  mode: "pilot",
  authorized: true,
  contacts: PILOT_ROLES.map((role) => ({ role, reference: "Rollen/" + role })),
};
export const load: LoadMeasurement = {
  kind: "load",
  objects: 100_001,
  controllers: 150,
  listMs: 999,
  createMs: 1999,
  exportMs: 29_999,
  importMs: 59_999,
  liveMs: 999,
};
export const recovery: RecoveryMeasurement = {
  kind: "recovery",
  lossSeconds: 86_400,
  serviceSeconds: 28_800,
};
export const comparison: GmsProof = {
  id: "70a18360-78c7-4b69-be3b-665c8aeb837a",
  controllerId: target.controllers[0]?.id ?? "",
  name: "AAA",
  deviceInstance: 1_500_228,
  deliveryVersion: 2,
  version: 1,
  mode: "integrator",
  reference: "Beleg/T12",
  ok: true,
};
export const context = { targets: [target], comparisons: [comparison] };
export const proof = (
  check: PilotCheck,
  match: Pick<GmsProof, "id" | "reference"> = comparison,
): PilotEvidence => ({
  kind: "evidence",
  check,
  state: PILOT_REQUIREMENTS[check].external ? "external" : "local",
  responsible: PILOT_REQUIREMENTS[check].responsible,
  basis: "Rev. B",
  reference: check === "gms" ? match.reference : "Beleg/" + check,
  result: "Geprüft",
  next: null,
  follows: null,
  measurements: check === "load" ? load : check === "recovery" ? recovery : null,
  comparisonId: check === "gms" ? match.id : null,
});
export const decision: Assessment = {
  kind: "assessment",
  positive: true,
  basis: "Rev. B",
  responsible: "mte",
  reference: "Beleg/Entscheid",
  reason: "Alle Belege liegen vor",
  fallback: "Rev. A",
  areas: PILOT_AREAS.map((area) => ({
    area,
    vote: "accepted",
    scope: "Übergabe für 228 1111 00",
    excel: "Kontrollstand",
    task: "Antrag abschliessen",
    responsible: "mte",
    priority: "normal",
    due: "2026-12-30",
  })),
};
export const log = (...actions: Array<PilotAction>) =>
  actions.map((action, index) => ({ version: index + 1, action }));
