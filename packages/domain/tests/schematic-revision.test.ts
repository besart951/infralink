import { expect, test } from "vite-plus/test";
import { compareRevisions } from "../src/schematic-revision.ts";
import { emptyEstimate } from "../src/schematic.ts";
import type { Schematic, PlanPosition } from "../src/schematic.ts";

const mark = (id: string, bmk: string, x = 0.4, label = "Antrieb"): PlanPosition => ({
  id,
  bmk,
  x,
  y: 0.5,
  label,
  source: { symbol: "M", x, y: 0.5 },
  signal: "",
  note: "",
  communication: "",
  estimate: emptyEstimate,
  page: 1,
  zoneId: null,
});
const sheet = (...positions: Array<PlanPosition>): Schematic => ({
  positions,
  pages: [{ capacity: 200, note: "" }],
  rooms: [],
  zones: [],
});

test("FA-810 T-20 · Eindeutige BMK überlebt neue Reihenfolge. Ort und laufende Nummer genügen nie", () => {
  const a = sheet(mark("pos-0", "V02"), mark("pos-1", "", 0.06), mark("pos-2", "V03"));
  const b = sheet(mark("pos-0", "V07"), mark("pos-1", "", 0.06), mark("new", "v02", 0.93));
  const diff = compareRevisions(a, b);
  expect(diff.map((row) => row.selected)).toEqual(["new", null, null]);
  expect(diff.map((row) => row.state)).toEqual(["changed", "candidate", "missing"]);
  expect(diff[1]?.suggestions).toContain("pos-1");
});

test("FA-810 · Dubletten und ein Wechsel der Geräteart bleiben ungeklärt", () => {
  const old = sheet(mark("1", "V1"), mark("2", "V1"), mark("3", "V3"), mark("4", "V4"));
  const update = sheet(
    mark("a", "V1"),
    mark("b", "V3", 0.4, "Pumpe"),
    mark("c", "V4"),
    mark("d", "V4"),
  );
  expect(compareRevisions(old, update).map((p) => p.state)).toEqual([
    "ambiguous",
    "ambiguous",
    "ambiguous",
    "ambiguous",
  ]);
});
import { reconcileRevision } from "../src/schematic-revision.ts";
const match = {
  previousId: "1",
  targetId: "2",
  action: "match" as const,
  link: true,
  corrections: true,
};
test("FA-811 · Übernahme braucht eine Entscheidung je Position. Zwei Altpositionen können nicht dieselbe Fundstelle überschreiben", () => {
  const old = sheet(mark("1", "V1"), mark("3", "V3"));
  const update = sheet(mark("2", "V1"));
  expect(reconcileRevision(old, old, update, [match]).ok).toBe(false);
  expect(reconcileRevision(old, old, update, [match, { ...match, previousId: "3" }]).ok).toBe(
    false,
  );
  expect(
    reconcileRevision(old, old, update, [match, { previousId: "3", action: "defer" }]).ok,
  ).toBe(true);
});

test("FA-811 T-20 · Eigene BMK und explizite Null übernehmen, Luftkonflikt je Richtung lösen, neue Fundstelle erhalten", () => {
  const before = sheet(mark("1", ""));
  const a = {
    ...before,
    pages: [{ capacity: 220, note: "" }],
    positions: [{ ...mark("1", "V1"), estimate: { ...emptyEstimate, AO: 0 } }],
  };
  const b = {
    ...sheet(mark("2", "", 0.7)),
    pages: [{ capacity: { supply: 270, extract: 200 }, note: "" }],
  };
  const first = reconcileRevision(before, a, b, [match]);
  if (!first.ok) {
    throw Error(first.error);
  }
  expect(first.value.fields.filter((v) => v.conflict).map((v) => v.key)).toEqual(["page:1:supply"]);
  expect(first.value.unresolved).toBe(2);
  const decision = reconcileRevision(
    before,
    a,
    b,
    [match],
    [
      { key: "page:1:supply", select: "custom", value: "235" },
      { key: "page:1:extract", select: "prior" },
    ],
  );
  if (!decision.ok) {
    throw Error(decision.error);
  }
  expect(decision.value.unresolved).toBe(0);
  expect(decision.value.drawing.positions).toMatchObject([
    { id: "2", bmk: "V1", x: 0.7, source: { x: 0.7 }, estimate: { AO: 0 } },
  ]);
  expect(decision.value.drawing.pages[0]?.capacity).toEqual({ supply: 235, extract: 220 });
  expect(b.positions[0]?.bmk).toBe("");
});

test("FA-811 · Raumnummern der Erkennung neu vergeben. Nur eindeutige Namen mappen und fehlende Bereiche einzeln prüfen", () => {
  const zone = { id: "za", name: "Ost", roomId: "ra" };
  const room = { id: "ra", page: 1, supply: 300, extract: 260, name: "Ost", outline: [] };
  const original = { ...sheet(mark("1", "V12")), zones: [zone], rooms: [room] };
  const previous = {
    ...original,
    positions: [{ ...mark("1", "V12"), zoneId: "za" }],
    rooms: [{ ...room, supply: 320 }],
    zones: [{ ...zone, name: "Konferenz" }],
  };
  const next = {
    ...sheet(mark("2", "V12")),
    zones: [{ ...zone, id: "zb", roomId: "rb" }],
    rooms: [{ ...room, id: "rb", supply: 350 }],
  };
  const r = reconcileRevision(
    original,
    previous,
    next,
    [match],
    [{ key: "zone:zb:name", select: "prior" }],
  );
  if (!r.ok) {
    throw Error(r.error);
  }
  expect(r.value.fields.filter((f) => f.conflict).map((f) => f.key)).toEqual(["room:rb:supply"]);
  expect(r.value.drawing.zones[0]?.name).toBe("Konferenz");
  expect(r.value.drawing.positions[0]?.zoneId).toBe("zb");
  const missing = reconcileRevision(original, previous, sheet(mark("2", "V12")), [match]);
  if (!missing.ok) {
    throw Error(missing.error);
  }
  expect(missing.value.unresolved).toBeGreaterThan(0);
  expect(missing.value.drawing.positions[0]?.zoneId).toBeNull();
});

import { analyseSchematic, planHeader } from "../src/schematic-analysis.ts";
test("FA-809 FA-810 · Plankopf nur vorschlagen, explizite BMK einem eindeutigen Symbol zuordnen", () => {
  const vec = {
    outlines: [],
    texts: [
      "Plan-Nr. 345.02",
      "Revision: F",
      "Titel: Lüftung Nord",
      "Gewerk: HLK",
      "T",
      "BMK: FT42",
    ].map((value, i) => ({ value, x: i === 5 ? 0.205 : 0.2, y: i < 4 ? 0.8 : 0.25, size: 0.01 })),
  };
  expect(planHeader("Schema.pdf", vec)).toEqual({
    number: "345.02",
    index: "F",
    title: "Lüftung Nord",
    trade: "HLK",
  });
  expect(analyseSchematic([vec]).positions[0]?.bmk).toBe("FT42");
  expect(
    analyseSchematic([
      { ...vec, texts: vec.texts.concat({ value: "T", x: 0.21, y: 0.25, size: 0.01 }) },
    ]).positions.every((p) => !p.bmk),
  ).toBe(true);
});

test("FA-811 T-20 · Quelle B bleibt sichtbar, auch nach einer Bearbeitung im Ziel. Übernahme von Mengen ausdrücklich bestätigen", () => {
  const source = sheet(),
    a = { ...source, pages: [{ capacity: { supply: 220, extract: 200 }, note: "" }] },
    originalB = { ...source, pages: [{ capacity: { supply: 280, extract: 200 }, note: "" }] };
  const pending = reconcileRevision(source, a, source, [], [], originalB);
  expect(pending).toMatchObject({
    ok: true,
    value: {
      unresolved: 1,
      fields: [{ original: "200", prior: "220", incoming: "280", revision: "200", conflict: true }],
    },
  });
  expect(reconcileRevision(source, a, source, [])).toMatchObject({
    ok: true,
    value: { unresolved: 1, fields: [{ conflict: false }] },
  });
  expect(
    reconcileRevision(source, a, source, [], [{ key: "page:1:supply", select: "prior" }]),
  ).toMatchObject({
    ok: true,
    value: { unresolved: 0, drawing: { pages: [{ capacity: { supply: 220 } }] } },
  });
  expect(
    reconcileRevision(
      source,
      a,
      source,
      [],
      [{ key: "page:1:supply", select: "custom", value: "abc" }],
    ),
  ).toMatchObject({ ok: true, value: { unresolved: 1, fields: [{ invalid: true }] } });
});
test("FA-811 T-20 · Bei unbekannter Herkunft auch über den Ort entscheiden. Gerätewiderspruch löscht die Vorauswahl", () => {
  const a = sheet(mark("1", "V01")),
    b = sheet(mark("2", "V01", 0.6));
  const preview = reconcileRevision(null, a, b, [match]);
  if (!preview.ok) {
    throw Error(preview.error);
  }
  expect(preview.value.fields).toContainEqual(
    expect.objectContaining({ key: "position:2:point", conflict: true }),
  );
  expect(
    compareRevisions(a, b, {
      previous: new Map([["1", "gerät-1"]]),
      next: new Map([["2", "gerät-2"]]),
    }),
  ).toMatchObject([{ selected: null, state: "ambiguous" }]);
});
