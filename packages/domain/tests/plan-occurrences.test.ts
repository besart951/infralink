import { expect, test } from "vite-plus/test";
import { projectPlanSummary } from "../src/plan-occurrences.ts";

const device = {
  id: "a",
  name: "Vtl14",
  objects: [
    { type: "BO" as const, hwPoints: { DO: 1, DI: 1, AO: 0, AI: 0 } },
    { type: "MI" as const, hwPoints: { DO: 0, DI: 3, AO: 0, AI: 0 } },
  ],
};
const plan = { planId: "s1", status: "active" as const, number: "101", index: "A", title: "Nord" };
const found = {
  positionId: "p1",
  ordinal: 1,
  page: 2,
  bmk: "V01",
  label: "Ventil",
  signal: "",
  communication: "",
  device,
};
const row = { ...plan, positions: [found] };
test("FA-814 T-21 · Ein Gerät auf zwei aktiven Plänen mit BO01 und MI01 zählt nur einmal", () => {
  const result = projectPlanSummary([
    row,
    { ...row, planId: "s2", positions: [{ ...found, bmk: "V02" }] },
    { ...row, planId: "s3", status: "archived" },
    { ...row, planId: "s4", status: "review" },
  ]);
  expect(result).toMatchObject({
    plans: 2,
    positions: 2,
    devices: 1,
    objects: 2,
    confirmed: { DO: 1, DI: 4, AI: 0, AO: 0 },
  });
  expect(result.occurrences).toHaveLength(2);
  expect(result.occurrences.map((v) => v.conflicts)).toEqual([["Plan-BMK"], ["Plan-BMK"]]);
  expect(projectPlanSummary([row])).toMatchObject({
    devices: 1,
    objects: 2,
    occurrences: [{ conflicts: [] }],
  });
});
test("FA-814 T-21 · Gleiche BMK führt nie zur Zusammenführung oder zur Bestätigung eines Vorschlags", () => {
  const data = projectPlanSummary([
    {
      ...plan,
      positions: [
        found,
        { ...found, positionId: "p2", device: { ...device, id: "b" } },
        { ...found, positionId: "p3", device: null },
      ],
    },
  ]);
  expect(data).toMatchObject({
    devices: 2,
    positions: 3,
    objects: 4,
    unconfirmed: 1,
    confirmed: { DO: 2, DI: 8, AI: 0, AO: 0 },
  });
  expect(data.occurrences[0]?.conflicts).toContain("Gleiche Plan-BMK bei mehreren Geräten");
});
test("FA-814 · Ein leerer Wert erzeugt keinen erfundenen Widerspruch", () => {
  const data = projectPlanSummary([
    { ...plan, positions: [found, { ...found, positionId: "x", bmk: "", signal: "0–10 V" }] },
  ]);
  expect(data.occurrences.every((o) => o.conflicts.length === 0)).toBe(true);
});

import { approvedPairs } from "../src/plan-occurrences.ts";
test("FA-813 T-21 · Bestätigte Paare beider Richtungen, auch bei geänderten Kennzeichen", () => {
  const a = { id: "a", drawing: { positions: [{ id: "alt" }, { id: "weg" }] } },
    b = {
      id: "b",
      drawing: { positions: [{ id: "neu" }, { id: "weitere" }] },
      previous: {
        id: "a",
        pairs: [
          { previousId: "alt", action: "match" as const, targetId: "neu" },
          { previousId: "weg", action: "remove" as const },
        ],
      },
    };
  expect(approvedPairs(a, b)?.get("alt")).toMatchObject({ action: "match", targetId: "neu" });
  expect(approvedPairs(a, b)?.get("weg")).toMatchObject({ action: "remove" });
  expect(approvedPairs(b, a)?.get("neu")).toMatchObject({ action: "match", targetId: "alt" });
  expect(approvedPairs(b, a)?.has("weitere")).toBe(false);
  expect(approvedPairs(a, { ...b, previous: { id: "z", pairs: [] } })).toBeUndefined();
});

import { snapshotDifference } from "../src/plan-occurrences.ts";
test("FA-813, PR-20 · Änderung von Einheit, Objekt-BMK oder Hardware auch ohne Versionswechsel erkennen", () => {
  const object = {
    id: "o",
    objectName: "BO01",
    description: "Freigabe",
    type: "BO" as const,
    address: 1,
    unit: "m",
    bmk: "F",
    origin: "template",
    hwPoints: { DO: 1, DI: 1, AO: 0, AI: 0 },
  };
  const base = {
    name: "X",
    version: 1,
    bmk: "Z",
    roomNumber: null,
    templateVersion: 1,
    templatePattern: "AaaVtlNN",
    controllerDescription: "Steuerung",
    plantName: "Lüftung",
    objects: [object],
  };
  expect(snapshotDifference(base, base)).toEqual([]);
  const sparse = { ...object, hwPoints: { DO: 1, DI: 1 } };
  expect(snapshotDifference(base, { ...base, objects: [sparse] })).toEqual([]);
  const moved = { ...object, hwPoints: { DI: 2 } };
  expect(snapshotDifference(base, { ...base, objects: [moved] })).toEqual(["BO01 · Hardware"]);
  expect(
    snapshotDifference(base, { ...base, objects: [{ ...object, bmk: "Y", unit: "mm" }] }),
  ).toEqual(["BO01 · Einheit", "BO01 · Objekt-BMK"]);
});
