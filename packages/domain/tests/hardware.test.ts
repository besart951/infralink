import { expect, test } from "vite-plus/test";
import { hardwareBalance, hardwarePoints } from "../src/index.ts";
const need = [
  {
    id: "bo",
    name: "Freigabe_BO01",
    description: "Freigabe",
    counts: { DO: 1, AO: 0, DI: 1, AI: 0 },
  },
  {
    id: "mi",
    name: "Betriebswahl_MI01",
    description: "Betriebswahl",
    counts: { DO: 0, AO: 0, DI: 3, AI: 0 },
  },
];
test("PR-20 FA-816 T-23 · AP–AS zählt Objekt, Typ und laufende Nummer einzeln", () => {
  expect([...hardwarePoints(need)]).toEqual([
    { objectId: "bo", kind: "DO", ordinal: 1 },
    { objectId: "bo", kind: "DI", ordinal: 1 },
    { objectId: "mi", kind: "DI", ordinal: 1 },
    { objectId: "mi", kind: "DI", ordinal: 2 },
    { objectId: "mi", kind: "DI", ordinal: 3 },
  ]);
  const result = hardwareBalance(need, []);
  expect(result.byType.DI).toEqual({
    required: 4,
    capacity: 0,
    used: 0,
    free: 0,
    reserved: 0,
    missing: 4,
    invalid: 0,
  });
  expect(result.byType.DO.missing).toBe(1);
  expect(result.errors).toEqual([]);
});

const channel = {
  id: "one",
  code: "1",
  kind: "DI",
  terminal: "X1",
  connection: "Meldung",
  reserve: false,
  target: { objectId: "mi", kind: "DI", ordinal: 2 },
} as const;
const unit = { id: "m1", slot: "A", label: "Testmodul", channels: [channel] };
test("FA-816 · reserviert, frei, zugewiesen und ungültig bleiben getrennt", () => {
  const result = hardwareBalance(need, [
    {
      ...unit,
      channels: [
        channel,
        { ...channel, id: "two", code: "2", terminal: "X2", reserve: true, target: null },
        { ...channel, id: "three", code: "3", terminal: "X3", target: null },
      ],
    },
  ]);
  expect(result.byType.DI).toEqual({
    required: 4,
    capacity: 3,
    used: 1,
    free: 1,
    reserved: 1,
    missing: 3,
    invalid: 0,
  });
  expect(result.errors).toHaveLength(0);
  expect(
    [...hardwarePoints(need, result.assigned)].flatMap((p) =>
      p.objectId === "mi" ? [p.ordinal] : [],
    ),
  ).toEqual([1, 3]);
  const after = hardwareBalance(need.slice(0, 1), [unit]);
  expect(after.byType.DI.invalid).toBe(1);
  expect(after.byType.DI.free).toBe(0);
  expect(after.errors.map((e) => e.code)).toContain("UNKNOWN_POINT");
});
test("FA-816 · Doppelte Zuweisung, Reserve, Fremdtyp, Mehrfachklemme und Lücke im Bedarf verhindern das Speichern", () => {
  const duplicate = { ...channel, code: "2", terminal: "X2" };
  const invalid = hardwareBalance(need, [
    {
      ...unit,
      channels: [
        channel,
        duplicate,
        { ...duplicate, kind: "AO", reserve: true },
        { ...channel, code: "4", terminal: "", target: { ...channel.target, ordinal: 4 } },
      ],
    },
    { ...unit, slot: " a ", channels: [channel] },
  ]);
  expect(invalid.errors.map((e) => e.code)).toEqual(
    expect.arrayContaining([
      "MODULE_ID",
      "SLOT",
      "CHANNEL",
      "TERMINAL",
      "DUPLICATE",
      "TYPE",
      "RESERVED",
      "UNKNOWN_POINT",
    ]),
  );
  expect(invalid.byType.DI.used).toBe(0);
  expect(invalid.byType.DI.missing).toBe(4);
});

test("FA-816 · Nach einer Reduktion kommt DI 3 nur mit neuer Zuweisung zurück", () => {
  const restored = { ...channel, target: { ...channel.target, ordinal: 3 } };
  const result = hardwareBalance(need, [{ ...unit, channels: [restored] }], ["mi/DI/3"]);
  expect(result.errors.map((e) => e.code)).toContain("UNKNOWN_POINT");
  expect(result.byType.DI).toMatchObject({ used: 0, missing: 4, invalid: 1 });
});
test("PR-20 · Gleiche Objektenden verschiedener Anlagen ändern die Zählung nicht", () => {
  const needs = ["1111", "1811"].map((id) => ({
    id,
    name: "B015_228_" + id + "_AAA_AnlSch01_MI01",
    description: "Betriebswahl",
    counts: { DO: 0, AO: 0, DI: 3, AI: 0 },
  }));
  const assigned = new Set(["1111/DI/1", "1111/DI/2", "1111/DI/3"]);
  expect([...hardwarePoints(needs, assigned)].map((p) => p.objectId)).toEqual([
    "1811",
    "1811",
    "1811",
  ]);
});
