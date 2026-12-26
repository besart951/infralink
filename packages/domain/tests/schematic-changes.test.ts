import { expect, test } from "vite-plus/test";
import { mergePlan, planDelta } from "../src/schematic-changes.ts";
import type { Schematic } from "../src/schematic.ts";
import { emptyEstimate } from "../src/schematic.ts";

const pos = {
  id: "p",
  x: 0.2,
  y: 0.3,
  page: 1,
  label: "Antrieb",
  bmk: "V1",
  source: { x: 0.2, y: 0.3, symbol: "M" },
  signal: "",
  communication: "",
  note: "",
  zoneId: null,
  estimate: emptyEstimate,
};
const base: Schematic = {
  pages: [{ capacity: 250, note: "" }],
  rooms: [{ id: "r", name: "Nord", outline: [], page: 1, supply: 110, extract: 120 }],
  zones: [],
  positions: [pos],
};

test("FA-704 FA-554 · Nur geänderte Felder und exakte alte und neue Werte je Eintrag vermitteln", () => {
  const mine = {
    ...base,
    pages: [{ capacity: { supply: 250, extract: 240 }, note: "" }],
    positions: [{ ...pos, bmk: "V2", estimate: { ...emptyEstimate, AO: 0 } }],
  };
  const result = planDelta(base, mine);
  expect(result.before).toEqual({
    "page:1:extract": "250",
    "position:p:bmk": '"V1"',
    "position:p:AO": "null",
  });
  expect(result.after).toEqual({
    "page:1:extract": "240",
    "position:p:bmk": '"V2"',
    "position:p:AO": "0",
  });
  expect(
    planDelta(base, { ...base, pages: [{ capacity: { supply: 250, extract: 250 }, note: "" }] })
      .rows.size,
  ).toBe(0);
  expect(planDelta(base, { ...base, rooms: [] }).before["room:r:name"]).toBe('"Nord"');
});

test("FA-708 T-18 · Verschieben und BMK im anderen Tab sowie einzelne I/O derselben Position zusammenführen", () => {
  const mine = { ...base, positions: [{ ...pos, x: 0.5, estimate: { ...emptyEstimate, AO: 0 } }] };
  const theirs = {
    ...base,
    positions: [{ ...pos, bmk: "V2", estimate: { ...emptyEstimate, AI: 1 } }],
  };
  const result = mergePlan(base, mine, theirs);
  expect(result.conflicts).toEqual([]);
  expect(result.drawing.positions).toMatchObject([
    { x: 0.5, bmk: "V2", estimate: { AO: 0, AI: 1 } },
  ]);
  expect(base.positions[0]).toEqual(pos);
});

test("FA-708 · Widerspruch je Feld entscheiden, ein Ort bleibt ein Koordinatenpaar", () => {
  const mine = {
    ...base,
    positions: [{ ...pos, x: 0.7, bmk: "V3" }],
    pages: [{ capacity: { supply: 220, extract: 250 }, note: "" }],
  };
  const theirs = {
    ...base,
    positions: [{ ...pos, y: 0.7, bmk: "V4" }],
    pages: [{ capacity: { supply: 300, extract: 340 }, note: "" }],
  };
  expect(
    mergePlan(base, mine, theirs)
      .conflicts.map((c) => c.key)
      .sort(),
  ).toEqual(["page:1:supply", "position:p:bmk", "position:p:point"]);
  const chosen = mergePlan(
    base,
    mine,
    theirs,
    new Map([
      ["position:p:point", "mine"],
      ["position:p:bmk", "theirs"],
      ["page:1:supply", "mine"],
    ]),
  );
  expect(chosen.drawing.positions).toMatchObject([{ x: 0.7, y: 0.3, bmk: "V4" }]);
  expect(chosen.drawing.pages[0]?.capacity).toEqual({ supply: 220, extract: 340 });
});

test("FA-708 PR-22 · Neue Bestätigung und neue Zonenbezüge schützen, auch wenn jemand die alte Zeile verwirft", () => {
  const removed = { ...base, positions: [], rooms: [] };
  const theirs = { ...base, zones: [{ id: "z", roomId: "r", name: "Neue Zone" }] };
  const result = mergePlan(
    base,
    removed,
    theirs,
    new Map([
      ["position:p", "mine"],
      ["room:r", "mine"],
    ]),
    new Set(["p"]),
  );
  expect(result.conflicts.map((c) => c.required)).toEqual(["theirs", "theirs"]);
  expect(result.drawing).toEqual(theirs);
});
test("FA-708 · Nach fremdem Verwerfen gibt es einen Konflikt, manuelles Behalten erfindet keine Fundstelle", () => {
  const result = mergePlan(
    base,
    { ...base, positions: [{ ...pos, bmk: "V7" }] },
    { ...base, positions: [] },
    new Map([["position:p", "mine"]]),
  );
  expect(result.conflicts.map((c) => c.key)).toEqual(["position:p"]);
  expect(result.drawing.positions).toMatchObject([{ bmk: "V7", source: null }]);
});

test("FA-704 · Selbst eine reine Umsortierung enthält die alten und neuen Nummern", () => {
  const first = { ...pos, id: "a" },
    second = { ...pos, id: "b" };
  const diff = planDelta(
    { ...base, positions: [first, second] },
    { ...base, positions: [second, first] },
  );
  expect(diff.before["position:a:reference"]).toBe('"01"');
  expect(diff.after["position:a:reference"]).toBe('"02"');
  expect(diff.before["position:b:reference"]).toBe('"02"');
  expect(diff.after["position:b:reference"]).toBe('"01"');
});
