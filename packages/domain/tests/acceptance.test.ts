import { expect, it } from "vite-plus/test";
import {
  requiredInspections,
  criteriaForRevision,
  defectHold,
  decideDefect,
  examineSource,
  reconcileDefects,
  handoverRow,
} from "../src/index.ts";
import type { DefectStatus, ApprovedCriteria, InspectionEntry, Defect } from "../src/index.ts";

const owner = { id: "mte", name: "Dora" };
const team = [owner];
const criteria: ApprovedCriteria = {
  version: 4,
  sourceId: "u3",
  reference: "Prüfplan 228 1111 00 · A",
  kinds: ["connection"],
  allowMajor: true,
};
const valve: DefectStatus = {
  severity: "critical",
  stage: "open",
  responsible: owner,
  due: "2027-01-31",
  exception: null,
};

it("T-29 · eine Meldung zur Nachprüfung ist keine Abnahme des kritischen Ventils (FA-822)", () => {
  expect(defectHold(valve, criteria, team)).toMatch(/kritisch/i);
  expect(defectHold({ ...valve, stage: "ready", exception: 4 }, criteria, team)).toMatch(
    /kritisch/i,
  );
  expect(defectHold({ ...valve, stage: "resolved" }, criteria, team)).toBeNull();
});

it("FA-822 · Restarbeit nur mit zuständigem Konto und Frist, Hinweise sperren nicht", () => {
  const job = { ...valve, severity: "minor" } as const;
  expect(defectHold({ ...job, due: null }, criteria, team)).toMatch(/Frist/);
  expect(defectHold(job, criteria, [])).toMatch(/zuständig/i);
  expect(defectHold({ ...job, responsible: null }, criteria, team)).toMatch(/zuständig/i);
  expect(defectHold(job, criteria, team)).toBeNull();
  expect(
    defectHold({ ...job, severity: "notice", responsible: null, due: null }, null, []),
  ).toBeNull();
  expect(defectHold({ ...job, severity: null }, criteria, team)).toMatch(/Einstufung/);
});

it("FA-822 · Einzelentscheid nur im erlaubten Geltungsbereich der Kriterienfassung", () => {
  const major = { ...valve, severity: "major", exception: 4 } as const;
  expect(defectHold({ ...major, exception: null }, criteria, team)).toMatch(/Entscheid/);
  expect(defectHold(major, null, team)).toMatch(/Behebung/);
  expect(defectHold(major, null, team)).toMatch(/Ohne gültigen Einzelentscheid/);
  expect(defectHold(major, { ...criteria, allowMajor: false }, team)).toMatch(/Behebung/);
  expect(defectHold(major, { ...criteria, version: 5 }, team)).toMatch(/Entscheid/);
  expect(defectHold({ ...major, due: null }, criteria, team)).toMatch(/Frist/);
  expect(defectHold(major, criteria, team)).toBeNull();
});

const point = "B015_228_2111_BAA_R03Vtl14_BO01";
const io = [
  {
    name: "I-O",
    columns: ["Typ"],
    rows: [
      handoverRow("p/DO/1", point + " · DO · 1", ["DO"]),
      handoverRow("p/DI/1", point + " · DI · 1", ["DI"]),
    ],
  },
];
const tested = (version: number, outcome: InspectionEntry["outcome"]): InspectionEntry => ({
  key: "connection/p/DO/1",
  outcome,
  note: "X7.1",
  photoId: null,
  at: "2026-12-22",
  by: "p",
  author: "Peter",
  version,
});
const bad = tested(1, "failed");
const report = () => examineSource("u3", io, [bad, tested(2, "passed")]);
function first(): Defect {
  const [one] = reconcileDefects(report().findings, []);
  if (!one) {
    throw new Error("Prüfbefund fehlt");
  }
  return one;
}
it("T-29 · BO01 zählt DO und DI getrennt. Positive Nachprüfung behält den Befund bis zur Bestätigung.", () => {
  const view = report();
  expect(view.coverage.find((c) => c.kind === "connection")).toEqual({
    kind: "connection",
    total: 2,
    open: 1,
  });
  expect(view.findings).toHaveLength(1);
  expect(first()).toMatchObject({
    title: point + " · DO · 1",
    failure: 1,
    stage: "reported",
    severity: null,
  });
  expect(view.findings[0]?.latest.outcome).toBe("passed");
});
it("FA-822 · gleiche Objektadresse an anderer Übergabe und erneute Störung verlieren keine offenen Mängel", () => {
  const closed = { ...first(), ...valve, stage: "resolved", exception: 4 } as const;
  expect(reconcileDefects(report().findings, [closed])).toEqual([closed]);
  const again = examineSource("u3", io, [tested(3, "blocked"), bad, tested(2, "passed")]);
  const second = examineSource("u4", io, [bad]);
  const now = reconcileDefects([...again.findings, ...second.findings], [closed]);
  expect(now).toHaveLength(2);
  expect(now.find((c) => c.sourceId === "u3")).toMatchObject({
    stage: "reported",
    exception: null,
    failure: 3,
    severity: "critical",
  });
  expect(now.find((c) => c.sourceId === "u4")?.stage).toBe("reported");
});

const review = {
  owner: true,
  userId: "mte",
  canPrepare: false,
  status: "review-phase-5",
  active: true,
  criteria,
  team,
  finding: report().findings[0] ?? null,
} as const;
const close = { action: "resolve", note: "X7.1 geprüft" } as const;
const consent = { action: "waive", note: "Freigabe nach dokumentierter Ersatzmassnahme" } as const;
const assess = {
  action: "assess",
  severity: "major",
  note: "Rückmeldung zeitweise unterbrochen",
  due: "2027-01-31",
  responsibleId: "mte",
} as const;
it("FA-822 · Bauherr stuft ein, prüft erneut und bestätigt. Kein Herabstufen oder Schliessen ohne Nachweis.", () => {
  const critical = { ...first(), ...valve };
  expect(decideDefect(critical, assess, review)).toEqual({ ok: false, error: "DOWNGRADE" });
  expect(decideDefect(critical, consent, review).ok).toBe(false);
  expect(decideDefect(critical, close, { ...review, owner: false })).toEqual({
    ok: false,
    error: "FORBIDDEN",
  });
  expect(decideDefect(critical, close, { ...review, finding: null })).toEqual({
    ok: false,
    error: "RETEST",
  });
  expect(decideDefect(critical, close, review)).toMatchObject({
    ok: true,
    value: { stage: "resolved" },
  });
});
it("FA-822 · wesentlicher Mangel nur mit begründeter Einzelentscheidung der Bauherrschaft", () => {
  const decision = decideDefect(first(), assess, review);
  expect(decision).toMatchObject({ ok: true, value: { severity: "major", responsible: owner } });
  if (!decision.ok) {
    return;
  }
  const major = decision.value;
  expect(decideDefect(major, { ...consent, note: " " }, review).ok).toBe(false);
  expect(decideDefect(major, consent, { ...review, criteria: null }).ok).toBe(false);
  expect(decideDefect(major, consent, { ...review, owner: false }).ok).toBe(false);
  expect(decideDefect(major, consent, { ...review, status: "execution-phase-5" }).ok).toBe(false);
  expect(decideDefect(major, consent, review)).toMatchObject({
    ok: true,
    value: { exception: 4, stage: "open" },
  });
  expect(decideDefect(first(), { ...assess, responsibleId: "inactive" }, review)).toMatchObject({
    ok: false,
    error: "RESPONSIBLE",
  });
});
it("T-29 · nach Abnahme kann das zuständige Konto Behebung melden, die Bauherrschaft schliesst ab", () => {
  const task = { ...first(), ...valve, severity: "minor" } as const;
  const ctx = { ...review, status: "accepted", owner: false } as const;
  const request = { action: "ready", note: "Kontakt neu beschriftet" } as const;
  expect(decideDefect(task, request, { ...ctx, userId: "anderer" }).ok).toBe(false);
  expect(decideDefect(task, request, ctx)).toMatchObject({ ok: true, value: { stage: "ready" } });
  expect(decideDefect(task, close, ctx).ok).toBe(false);
  expect(decideDefect(task, close, { ...ctx, owner: true })).toMatchObject({
    ok: true,
    value: { stage: "resolved" },
  });
});

it("T-29 · Freigabe braucht vorhandene Pflichtpunkte, ein unbekannter DI sperrt", () => {
  const { coverage } = report();
  expect(requiredInspections(null, coverage)).toHaveLength(1);
  expect(requiredInspections({ ...criteria, kinds: ["function"] }, coverage)).toEqual([
    expect.stringMatching(/keine/i),
  ]);
  expect(requiredInspections(criteria, coverage)).toEqual([
    expect.stringMatching(/Anschluss.*1.*ungeprüft/i),
  ]);
  expect(
    requiredInspections(
      criteria,
      examineSource("u3", io, [bad, { ...tested(2, "passed"), key: "connection/p/DI/1" }]).coverage,
    ),
  ).toEqual([]);
});

it("T-29 · erneute Blockade nach erledigtem Hinweis braucht eine neue Beurteilung", () => {
  const previous = { ...first(), severity: "notice", stage: "resolved" } as const;
  const next = examineSource("u3", io, [bad, tested(3, "blocked")]);
  const [item] = reconcileDefects(next.findings, [previous]);
  if (!item) {
    throw new Error("Fehlende Meldung");
  }
  expect(defectHold(item, criteria, [])).toMatch(/Einstufung/);
  expect(decideDefect(item, { action: "ready", note: "Bereit" }, review).ok).toBe(false);
});
it("FA-822 · Einzelentscheid ohne Restarbeit zulässig, vereinbarte Frist und Zuständigkeit bleiben erhalten", () => {
  const major = {
    ...valve,
    severity: "major",
    exception: 4,
    responsible: null,
    due: null,
  } as const;
  expect(defectHold(major, criteria, team)).toBeNull();
  for (const severity of ["major", "minor"] as const) {
    const task = { ...first(), ...valve, severity };
    const accepted = { ...review, status: "accepted" } as const;
    expect(
      decideDefect(task, { ...assess, severity, due: null, responsibleId: null }, accepted),
    ).toMatchObject({ ok: false, error: "TRACKING" });
    expect(decideDefect(task, { ...assess, severity }, accepted).ok).toBe(true);
  }
});

it("T-30 · FA-822 · Nachweis, Freigabe und Einzelentscheid gehören zur jeweiligen Abnahmerevision", () => {
  const sources = new Set(["u3", "u5"]);
  const approval = { version: 4, record: { kind: "criteria" as const, criteria } };
  const receipt = {
    version: 6,
    record: {
      kind: "receipt" as const,
      revision: 1,
      name: "B",
      criteria,
      coverage: [],
      rounds: [],
      items: [],
    },
  };
  const old = [approval, receipt];
  const open = { ...valve, severity: "major" as const, exception: 4 };
  expect(criteriaForRevision("review-phase-5", [approval], sources)).toEqual(criteria);
  expect(criteriaForRevision("accepted", old, sources)).toEqual(criteria);
  expect(criteriaForRevision("accepted", old, new Set(["u5"]))).toBeNull();
  expect(criteriaForRevision("draft", old, sources)).toBeNull();
  expect(criteriaForRevision("execution-phase-5", old, sources)).toBeNull();
  expect(criteriaForRevision("review-phase-5", old, sources)).toBeNull();
  const legacy = { ...approval, version: 7 };
  expect(criteriaForRevision("accepted", [...old, legacy], sources)).toEqual(criteria);
  expect(criteriaForRevision("review-phase-5", [...old, legacy], sources)).toBeNull();
  const reissued = { ...approval.record, previousReceiptVersion: receipt.version };
  const wrongLink = { ...reissued, previousReceiptVersion: receipt.version - 1 };
  expect(
    criteriaForRevision("review-phase-5", [...old, { record: wrongLink, version: 8 }], sources),
  ).toBeNull();
  const renewed = criteriaForRevision(
    "review-phase-5",
    [...old, legacy, { record: reissued, version: 8 }],
    sources,
  );
  expect(renewed).toEqual({ ...criteria, version: 8 });
  expect(defectHold(open, renewed, team)).toMatch(/Entscheid/);
});
