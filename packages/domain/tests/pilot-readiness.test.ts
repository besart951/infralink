import { expect, test } from "vite-plus/test";
import { CHECKS, pilotProblem, pilotReadiness } from "../src/index.ts";
import {
  authorizedPilot as start,
  load,
  recovery,
  comparison,
  context,
  proof,
  decision,
  log,
} from "./pilot.fixture.ts";
test("T-36 · NFA-101 bis NFA-106 · 70,1 Sekunden dürfen nie als bestanden gelten. Nachtest ergänzt den Verlauf.", () => {
  const row = proof("load");
  const slow = { ...row, measurements: { ...load, importMs: 70_100 } };
  expect(pilotProblem(log(start), slow, context)).toBe("LIMIT");
  const failed = {
    ...slow,
    state: "failed",
    next: "Mit reduziertem Abfrageaufwand wiederholen",
  } as const;
  expect(pilotProblem(log(start), failed, context)).toBeUndefined();
  const before = log(start, failed);
  expect(pilotProblem(before, row, context)).toBe("FOLLOW_UP");
  const again = { ...row, follows: 2 };
  expect(pilotProblem(before, again, context)).toBeUndefined();
  const rating = pilotReadiness(log(start, failed, again), context);
  expect(rating.checks.find((item) => item.key === "load")).toMatchObject({
    state: "local",
    met: true,
    attempts: 2,
  });
  for (const metrics of [
    { listMs: 1000 },
    { createMs: 2000 },
    { liveMs: 1000 },
    { exportMs: 30_000 },
    { importMs: 60_000 },
    { objects: 100_000 },
    { controllers: 149 },
  ]) {
    expect(
      pilotProblem(log(start), { ...row, measurements: { ...load, ...metrics } }, context),
    ).toBe("LIMIT");
  }
  expect(pilotProblem(log(start), row, context)).toBeUndefined();
});
test("T-36 · Datenverlust bis 24 h und Rückkehr des ganzen Dienstes bis 8 h, Grenzwerte eingeschlossen", () => {
  const check = proof("recovery");
  expect(pilotProblem(log(start), check, context)).toBeUndefined();
  for (const values of [{ lossSeconds: 86_401 }, { serviceSeconds: 28_801 }]) {
    expect(
      pilotProblem(log(start), { ...check, measurements: { ...recovery, ...values } }, context),
    ).toBe("LIMIT");
  }
});
test("FA-827 · Testlauf, unvollständige oder überholte Belege und Rückfall sperren eine positive Bewertung", () => {
  const steps = CHECKS.map((key) => proof(key));
  const complete = log(start, ...steps);
  for (const [index, row] of steps.entries()) {
    expect(pilotProblem(complete.slice(0, index + 1), row, context)).toBeUndefined();
    expect(pilotProblem(complete.slice(0, index + 1), decision, context)).toBe("BLOCKED");
  }
  const simulation = { ...start, mode: "local", authorized: false } as const;
  expect(pilotProblem(log(simulation), proof("monitoring"), context)).toBe("SIMULATION");
  expect(pilotProblem(log(simulation, ...steps), decision, context)).toBe("BLOCKED");
  expect(pilotProblem(complete, { ...decision, areas: decision.areas.slice(1) }, context)).toBe(
    "AREAS",
  );
  expect(pilotProblem(complete, decision, context)).toBeUndefined();
  const approved = log(start, ...steps, decision);
  expect(pilotReadiness(approved, context)).toMatchObject({ positive: true, ready: true });
  expect(pilotReadiness(approved, { ...context, targets: [] }).positive).toBe(false);
  expect(
    pilotReadiness(
      log(start, ...steps, decision, {
        kind: "stop",
        basis: "Rev. A",
        reason: "Befund",
        reference: "Pruefung/Stopp",
      }),
      context,
    ).positive,
  ).toBe(false);
  expect(
    pilotReadiness(
      log(start, ...steps, decision, { ...(steps[0] ?? proof("plants")), follows: 2 }),
      context,
    ),
  ).toMatchObject({ positive: false, ready: true });
  expect(pilotProblem(log(start), { ...decision, positive: false }, context)).toBeUndefined();
});
test("T-12 · Der passende unabhängige Beleg von AAA ist verbindlich. Ein fehlerhafter Nachtest ist sichtbar", () => {
  const row = proof("gms");
  for (const changed of [
    { mode: "local" } as const,
    { ok: false },
    { name: "BAA" },
    { deviceInstance: 1 },
    { reference: "Anderer/Beleg" },
  ]) {
    expect(
      pilotProblem(log(start), row, { ...context, comparisons: [{ ...comparison, ...changed }] }),
    ).toBe("GMS_PROOF");
  }
  const newer = { ...comparison, id: "neuer", version: 2, ok: false };
  const state = pilotReadiness(log(start, ...CHECKS.map((key) => proof(key)), decision), {
    ...context,
    comparisons: [comparison, newer],
  });
  expect(state.positive).toBe(false);
  expect(state.checks.find((item) => item.key === "gms")?.met).toBe(false);
  expect(
    pilotProblem(log(start), { ...proof("plants"), comparisonId: "unzulässig" }, context),
  ).toBe("GMS_PROOF");
});

test("FA-827 · Auch bei zwölf Belegen sperrt schon ein offener oder abgelehnter Fachentscheid die positive Bewertung", () => {
  const complete = log(start, ...CHECKS.map((key) => proof(key)));
  for (const area of decision.areas) {
    for (const vote of ["open", "rejected"] as const) {
      const next = {
        ...decision,
        areas: decision.areas.map((item) => (item.area === area.area ? { ...item, vote } : item)),
      };
      expect(pilotProblem(complete, next, context)).toBe("BLOCKED");
      expect(pilotProblem(complete, { ...next, positive: false }, context)).toBeUndefined();
    }
  }
});
