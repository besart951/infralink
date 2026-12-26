import { planDelta } from "@infralink/domain";
import type { Schematic } from "@infralink/domain";
import { expect, test } from "vite-plus/test";
import { newPosition, newRoom, planValidation } from "./plan-edit.ts";

test("FA-803 FA-805 · unzulässige Luftmengen und I/O vor dem Sammelspeichern benennen, unbekannt und null unterscheiden", () => {
  const room = newRoom(1, []);
  const p = newPosition(1, { x: 0.25, y: 0.7 });
  const drawing: Schematic = {
    pages: [{ capacity: null, note: "" }],
    rooms: [room],
    zones: [],
    positions: [p],
  };
  expect(planValidation(drawing)).toBeNull();
  expect(planValidation({ ...drawing, rooms: [{ ...room, supply: -10 }] })).toContain("Luft");
  expect(planValidation({ ...drawing, pages: [{ capacity: Infinity, note: "" }] })).toContain(
    "Luft",
  );
  const estimate = (DO: number) =>
    planValidation({ ...drawing, positions: [{ ...p, estimate: { ...p.estimate, DO } }] });
  expect(estimate(0)).toBeNull();
  for (const n of [1.5, -1, 10_000, Number.NaN]) {
    expect(estimate(n)).toContain("DO");
  }
});

const planChanges = (before: Schematic, next: Schematic) => planDelta(before, next).rows;
test("FA-804 FA-554 · Rücknahme einer Änderung benötigt keinen neuen Planstand", () => {
  const p = newPosition(1, { x: 0.25, y: 0.25 });
  const room = newRoom(1, []);
  const before: Schematic = {
    positions: [p],
    pages: [{ capacity: null, note: "" }],
    rooms: [room],
    zones: [],
  };
  expect(planChanges(before, { ...before, positions: [{ ...p }] }).size).toBe(0);
  const next = {
    ...before,
    positions: [{ ...p, bmk: "X" }],
    rooms: [],
    pages: [{ capacity: 42, note: "" }],
  };
  expect(planChanges(before, next)).toEqual(
    new Set(["position:" + p.id, "room:" + room.id, "page:1"]),
  );
  expect(planChanges(next, before)).toEqual(planChanges(before, next));
});
