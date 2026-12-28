import { test, expect } from "vite-plus/test";
import { pilotState, pilotProblem, samePilotTarget } from "../src/index.ts";
import { target, source, start, conflict, clarify, resume } from "./pilot.fixture.ts";
import type { PilotAction } from "../src/index.ts";

const log = (...actions: Array<PilotAction>) =>
  actions.map((action, index) => ({ version: index + 1, action }));
test("FA-826 · T-35 · Ein echter Pilot braucht einen eigenen Start und alle Zuständigkeiten", () => {
  expect(pilotProblem([], start)).toBeUndefined();
  const pilot = { ...start, mode: "pilot" } as const;
  expect(pilotProblem([], pilot)).toBe("CONTACTS");
  const named = {
    ...pilot,
    contacts: start.contacts.map(({ role }) => ({ role, reference: "Akte/" + role })),
  };
  expect(pilotProblem([], named)).toBe("AUTHORIZATION");
  expect(pilotProblem([], { ...named, authorized: true })).toBeUndefined();
  expect(
    pilotProblem([], {
      ...named,
      contacts: [...named.contacts.slice(1), ...named.contacts.slice(-1)],
    }),
  ).toBe("CONTACTS");
  expect(pilotProblem([], { ...start, until: "2026-12-20" })).toBe("PERIOD");
  expect(
    pilotProblem([], { ...start, plants: { ...source, reference: "https://dms.example/privat" } }),
  ).toBe("REFERENCE");
  expect(pilotProblem([], conflict)).toBe("MISSING");
  expect(pilotProblem([], { ...start, b5: start.plants })).toBe("SOURCES");
  expect(
    pilotProblem([], { ...start, control: { ...start.b5, reference: "Probe/Getrennte-Kopie" } }),
  ).toBeUndefined();
  expect(pilotProblem([], { ...start, agreement: "dms.example/zugang" })).toBe("REFERENCE");
  expect(pilotProblem(log(start), named)).toBe("STARTED");
  expect(samePilotTarget(target, { ...target, controllers: [] })).toBe(false);
  expect(
    samePilotTarget(target, {
      ...target,
      controllers: [{ id: "anderer", name: "AAA", deviceInstance: 1_500_228 }],
    }),
  ).toBe(false);
  expect(samePilotTarget(target, target)).toBe(true);
});
test("T-35 · Die ungeklärte Schrankzuordnung bleibt auch nach einem Rückfall offen", () => {
  const rollback: PilotAction = {
    kind: "rollback",
    basis: "Rev. A",
    reason: "Widerspruch",
    reference: "Probe/Rueckfall",
  };
  const entries = log(start, conflict, rollback);
  expect(pilotState(entries)).toMatchObject({
    status: "rollback",
    pending: [{ version: 2, action: conflict }],
  });
  expect(pilotProblem(entries, resume)).toBe("PENDING");
  expect(pilotProblem(entries, { ...clarify, conflict: 1 })).toBe("CONFLICT");
  expect(pilotProblem(entries, clarify)).toBeUndefined();
  const done = log(start, conflict, rollback, clarify);
  expect(pilotProblem(done, clarify)).toBe("CONFLICT");
  expect(pilotProblem(done, resume)).toBeUndefined();
  expect(pilotProblem(done, { ...resume, retest: "" })).toBe("REFERENCE");
  expect(pilotState([...done, { version: 5, action: resume }])).toMatchObject({
    status: "running",
    pending: [],
  });
  expect(pilotProblem(log(start), resume)).toBe("RUNNING");
});
test("T-35 · Mehrere Konflikte bleiben getrennt. Klären allein bestätigt keine Wiederaufnahme.", () => {
  const other = { ...conflict, subject: "228 1111" };
  const state = pilotState(log(start, conflict, other, clarify));
  expect(state).toMatchObject({ status: "paused", pending: [{ version: 3, action: other }] });
  const stopped: PilotAction = {
    kind: "stop",
    basis: "Rev. A",
    reason: "Falsche Rechte",
    reference: "Nachweis/Stopp",
  };
  expect(pilotState(log(start, stopped)).status).toBe("paused");
  expect(pilotProblem(log(start, stopped), stopped)).toBe("PAUSED");
  const back = { ...stopped, kind: "rollback" } as const;
  expect(pilotProblem(log(start, stopped), back)).toBeUndefined();
  expect(pilotProblem(log(start, back), stopped)).toBe("PAUSED");
  expect(pilotProblem(log(start, back), back)).toBe("ROLLED_BACK");
  expect(pilotState(log(start, conflict, clarify)).status).toBe("paused");
  expect(pilotProblem(log(start, conflict), { ...clarify, reference: "../privat" })).toBe(
    "REFERENCE",
  );
});
