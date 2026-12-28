import { PILOT_ROLES } from "../src/index.ts";
import type { PilotAction, PilotStart } from "../src/index.ts";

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
