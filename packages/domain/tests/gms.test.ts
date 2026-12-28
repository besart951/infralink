import { describe, expect, test } from "vite-plus/test";
import { compareGms, isEvidenceReference } from "../src/index.ts";
import type { GmsSnapshot } from "../src/index.ts";

const sensor = {
  type: "AI",
  objectName: "B015_228_2111_AAA_R03Tem01_AI01",
  instanceNumber: 27,
  unitCode: 62,
  stateTexts: [],
} as const;
const mode = {
  type: "MV",
  objectName: "B015_228_2111_AAA_R03Vtl01_MV01",
  instanceNumber: 27,
  unitCode: null,
  stateTexts: ["Aus", "Kühlen", "Heizen"],
} as const;
const summary = {
  ok: true,
  expected: 2,
  actual: 2,
  missing: 0,
  extra: 0,
  names: 0,
  units: 0,
  stateTexts: 0,
};
const expected: GmsSnapshot = {
  controller: "AAA",
  deviceInstance: 1_500_228,
  objects: [sensor, mode],
};
const compare = (objects: GmsSnapshot["objects"]) => compareGms(expected, { ...expected, objects });

describe("FA-825 · T-12 · T-34 · Rückvergleich gegen den EDE-Prüfstand", () => {
  test("Instanz pro Typ eindeutig, Reihenfolge der Objekte beliebig", () => {
    expect(compare([mode, sensor])).toEqual({ ok: true, value: { summary, differences: [] } });
  });
  test("gleich viele Objekte, drei Fehler an zwei Objekten mit Fundstellen", () => {
    const first = { ...mode, stateTexts: ["Aus", "Heizen", "Kühlen"] };
    const second = { ...sensor, objectName: sensor.objectName + " ", unitCode: null };
    expect(compare([first, second])).toEqual({
      ok: true,
      value: {
        summary: { ...summary, ok: false, names: 1, units: 1, stateTexts: 1 },
        differences: [
          {
            objectName: sensor.objectName,
            type: "AI",
            instanceNumber: 27,
            expectedPosition: 1,
            actualPosition: 2,
            changes: [
              { field: "name", expected: sensor.objectName, actual: second.objectName },
              { field: "unit", expected: 62, actual: null },
            ],
          },
          {
            objectName: mode.objectName,
            type: "MV",
            instanceNumber: 27,
            expectedPosition: 2,
            actualPosition: 1,
            changes: [{ field: "states", expected: mode.stateTexts, actual: first.stateTexts }],
          },
        ],
      },
    });
  });
  test("Fehlende und zusätzliche Nummer bleiben sichtbar, auch wenn der Name gleich ist", () => {
    expect(compare([{ ...sensor, instanceNumber: 28 }, mode])).toMatchObject({
      ok: true,
      value: {
        summary: { ...summary, ok: false, missing: 1, extra: 1 },
        differences: [
          {
            type: "AI",
            instanceNumber: 27,
            actualPosition: null,
            changes: [{ field: "missing", expected: sensor.objectName, actual: null }],
          },
          {
            type: "AI",
            instanceNumber: 28,
            expectedPosition: null,
            changes: [{ field: "extra", expected: null, actual: sensor.objectName }],
          },
        ],
      },
    });
    expect(compare([])).toMatchObject({
      ok: true,
      value: { summary: { ok: false, actual: 0, missing: 2 } },
    });
  });
  test("Doppelte Namen, Typ-Instanzen und falsche Steuerung sperren den Vergleich", () => {
    for (const duplicate of [
      { ...mode, objectName: sensor.objectName },
      { ...sensor, objectName: "Weiteres Objekt" },
    ]) {
      const invalid = { ...expected, objects: [sensor, duplicate] };
      expect(compareGms(invalid, expected)).toEqual({ ok: false, error: "INVALID_SOURCE" });
      expect(compareGms(expected, invalid)).toEqual({ ok: false, error: "INVALID_TARGET" });
    }
    for (const change of [{ controller: "BAA" }, { deviceInstance: 1_501_228 }]) {
      expect(compareGms(expected, { ...expected, ...change })).toEqual({
        ok: false,
        error: "DEVICE_MISMATCH",
      });
    }
    expect(compareGms({ ...expected, objects: [] }, expected)).toEqual({
      ok: false,
      error: "INVALID_SOURCE",
    });
  });
});

test("T-34 · nur die Ablagekennung ohne Link, Pfad oder Zugriffsparameter erfassen", () => {
  for (const value of ["DMS-2026/18", "Nachweis.17", "FZAG_0815"]) {
    expect(isEvidenceReference(value)).toBe(true);
  }
  for (const value of [
    "../QB-1",
    "TEST//17",
    "file://test",
    "https://example.test/p",
    "user@example.test",
    "ZUGANG?key=value",
    "Protokoll\n17",
    " 17 ",
    "www.example.test",
    "ablage.example/s/abc123",
    "DOK.example",
    "DL.Example.Test/s/7",
    "192.0.2.1/s/7",
    "A".repeat(121),
  ]) {
    expect(isEvidenceReference(value)).toBe(false);
  }
});
