import { describe, expect, test } from "vite-plus/test";
import type { B4Combination } from "../src/index.ts";
import {
  b4RequestPart,
  canonicalSystemPart,
  findB4Combination,
  isRoomOrZone,
  selectableApparatus,
  selectableSystemParts,
} from "../src/index.ts";

const roomAutomation = { from: 2111, to: 2299 };
const cooling = { from: 4211, to: 4299 };

/** Auszug aus «Abgleich_Hierarchie B4» der Referenzliste. */
const combinations: ReadonlyArray<B4Combination> = [
  { plantCodeRange: roomAutomation, systemPart: "Sgk", apparatus: "Aut", status: "active" },
  { plantCodeRange: roomAutomation, systemPart: "R01", apparatus: "Vtl", status: "active" },
  { plantCodeRange: roomAutomation, systemPart: "R01", apparatus: "Tem", status: "active" },
  { plantCodeRange: roomAutomation, systemPart: "R01", apparatus: "Ulk", status: "retiring" },
  { plantCodeRange: cooling, systemPart: "Anl", apparatus: "Alg", status: "active" },
];

describe("Räume und Zonen", () => {
  test("R03 wird wie R01 behandelt", () => {
    expect(canonicalSystemPart("R03")).toBe("R01");
    expect(canonicalSystemPart("Z12")).toBe("Z01");
    expect(canonicalSystemPart("Zul")).toBe("Zul");
    expect(isRoomOrZone("R03")).toBe(true);
    expect(isRoomOrZone("Rad")).toBe(false);
  });
});

describe("findB4Combination (PR-06, PR-07)", () => {
  test("R03Vtl in Anlage 2111 ist zulässig", () => {
    expect(findB4Combination(combinations, 2111, "R03", "Vtl").ok).toBe(true);
  });

  test("Anl + Sol in Anlage 4211 fehlt in B4 (T-05)", () => {
    expect(findB4Combination(combinations, 4211, "Anl", "Sol")).toEqual({
      ok: false,
      error: { code: "PR-06", plantCode: 4211, systemPart: "Anl", apparatus: "Sol" },
    });
  });

  test("auslaufender Eintrag wird gefunden, mit Status für PR-07", () => {
    const result = findB4Combination(combinations, 2111, "R02", "Ulk");
    expect(result.ok && result.value.status).toBe("retiring");
  });
});

describe("stufenweise Auswahl (FA-501, FA-404)", () => {
  test("Anlageteile nur aus dem Bereich der Anlage", () => {
    expect(selectableSystemParts(combinations, 2111)).toEqual(["Sgk", "R01"]);
    expect(selectableSystemParts(combinations, 4211)).toEqual(["Anl"]);
  });

  test("Apparate ohne auslaufende Einträge", () => {
    expect(selectableApparatus(combinations, 2111, "R03")).toEqual(["Vtl", "Tem"]);
  });

  test("ausserhalb jedes Bereichs ist nichts wählbar", () => {
    expect(selectableSystemParts(combinations, 9911)).toEqual([]);
  });
});

test("PR-06 #242 · Ungültige Raumcodes auch bei fehlerhaften Katalogzeilen ausschliessen", () => {
  for (const systemPart of ["R00", "Z00", "RNN", "ZNN"]) {
    const source: ReadonlyArray<B4Combination> = [
      ...combinations,
      { plantCodeRange: roomAutomation, systemPart, apparatus: "Vtl", status: "active" },
    ];
    expect(isRoomOrZone(systemPart)).toBe(false);
    expect(findB4Combination(source, 2111, systemPart, "Vtl").ok).toBe(false);
    expect(selectableSystemParts(source, 2111)).not.toContain(systemPart);
    expect(selectableApparatus(source, 2111, systemPart)).toEqual([]);
  }
});

test("FA-411 PR-06 #242 · B4-Anträge führen gültige Muster auf den Vertreter zurück", () => {
  for (const kind of ["R", "Z"]) {
    expect(b4RequestPart(kind + "NN")).toBe(kind + "01");
    expect(b4RequestPart(kind + "99")).toBe(kind + "01");
    expect(b4RequestPart(kind + "00")).toBeUndefined();
  }
  expect(b4RequestPart("Zul")).toBe("Zul");
});
