import { describe, expect, test } from "vite-plus/test";
import {
  formatRoomCode,
  suggestControllerLetter,
  suggestMstpDevice,
  suggestDeviceInstance,
  suggestInstanceNumber,
  suggestMediaCabinetSuffix,
  suggestPlantCode,
  suggestPosition,
  suggestRoomIndex,
} from "../src/index.ts";

/** Anlagen des Referenzschaltschranks 228 1111 00 (Auszug). */
const referencePlants = [1111, 1116, 1811, 2111, 3611, 3612, 3613, 3614, 4211, 5712];

describe("suggestPlantCode (FA-203)", () => {
  test("zweite Lüftung neben 1111 und 1116 ergibt 1117", () => {
    expect(suggestPlantCode(11, referencePlants)).toEqual({ ok: true, value: 1117 });
  });

  test("leere Anlageart beginnt bei 11", () => {
    expect(suggestPlantCode(21, [])).toEqual({ ok: true, value: 2111 });
  });

  test("Laufnummern mit 0 werden übersprungen, Endziffer 9 ist gültig (Nummerierungskatalog 3.1)", () => {
    expect(suggestPlantCode(11, [1118])).toEqual({ ok: true, value: 1119 });
    expect(suggestPlantCode(11, [1119])).toEqual({ ok: true, value: 1121 });
  });

  test("Teilbereich der Anlageart aus B4: Abwasserhebeanlagen 5411–5449", () => {
    expect(suggestPlantCode(54, [5411, 5448], { from: 5411, to: 5449 })).toEqual({
      ok: true,
      value: 5449,
    });
    expect(suggestPlantCode(54, [5411, 5449], { from: 5411, to: 5449 })).toEqual({
      ok: true,
      value: 5412,
    });
    expect(suggestPlantCode(54, [5411, 5448], { from: 5451, to: 5499 })).toEqual({
      ok: true,
      value: 5451,
    });
  });

  test("ungültige Anlageart mit 0", () => {
    expect(suggestPlantCode(10, []).ok).toBe(false);
  });
});

describe("suggestControllerLetter (FA-205)", () => {
  test("dritter Controller erhält C", () => {
    expect(suggestControllerLetter(["A", "B"])).toEqual({ ok: true, value: "C" });
  });

  test("erster Controller erhält A", () => {
    expect(suggestControllerLetter([])).toEqual({ ok: true, value: "A" });
  });

  test("nach Z wird eine Lücke genutzt", () => {
    expect(suggestControllerLetter(["A", "Z"])).toEqual({ ok: true, value: "B" });
  });
});

describe("suggestDeviceInstance (FA-206)", () => {
  test("Referenz AAA: 1500228", () => {
    expect(suggestDeviceInstance(15, "A", 228)).toEqual({ ok: true, value: 1_500_228 });
  });

  test("CAA: 1502228", () => {
    expect(suggestDeviceInstance(15, "C", 228)).toEqual({ ok: true, value: 1_502_228 });
  });

  test("ab IWS-Nummer 42 ausserhalb des BACnet-Bereichs (PR-09)", () => {
    expect(suggestDeviceInstance(42, "A", 228)).toEqual({
      ok: false,
      error: { code: "PR-09", reason: "out-of-range", value: 4_200_228 },
    });
  });

  test("ungültige IWS-Nummer oder Gebäudegruppe ist ein Eingabefehler", () => {
    expect(suggestDeviceInstance(1.5, "A", 228)).toEqual({
      ok: false,
      error: { code: "INPUT_INVALID", field: "iwsNumber", value: 1.5 },
    });
    expect(suggestDeviceInstance(15, "A", 1228)).toEqual({
      ok: false,
      error: { code: "INPUT_INVALID", field: "buildingGroup", value: 1228 },
    });
  });

  test("ungültiger Controller-Buchstabe ist ein Fehler statt NaN", () => {
    expect(suggestDeviceInstance(15, "a", 228)).toEqual({
      ok: false,
      error: { code: "CONTROLLER_LETTER_INVALID", letter: "a" },
    });
  });
});

describe("suggestPosition (FA-502, T-04)", () => {
  test("höchste R07Vtl31 ergibt 32", () => {
    expect(suggestPosition([3, 14, 31])).toEqual({ ok: true, value: 32 });
  });

  test("nach R02Vtl13 folgt 14", () => {
    expect(suggestPosition([13])).toEqual({ ok: true, value: 14 });
  });

  test("bei 99 wird die kleinste Lücke vorgeschlagen", () => {
    expect(suggestPosition([1, 99])).toEqual({ ok: true, value: 2 });
  });
});

describe("Räume, Medienschränke, Instanznummern", () => {
  test("neuer Raum nach R01 und R02 ist R03 (FA-210)", () => {
    const next = suggestRoomIndex("R", [1, 2]);
    expect(next.ok && formatRoomCode("R", next.value)).toBe("R03");
  });

  test("Medienschrank .01 vorhanden ergibt .02", () => {
    expect(suggestMediaCabinetSuffix([1])).toEqual({ ok: true, value: 2 });
  });

  test("Instanznummer: höchste vorhandene + 1 (Kapitel 6.6)", () => {
    expect(suggestInstanceNumber([1, 2, 7])).toEqual({ ok: true, value: 8 });
    expect(suggestInstanceNumber([])).toEqual({ ok: true, value: 1 });
  });

  test("voller Bereich ergibt einen Fehler statt einer Exception", () => {
    const all = Array.from({ length: 99 }, (_, index) => index + 1);
    expect(suggestPosition(all)).toEqual({
      ok: false,
      error: { code: "NO_FREE_NUMBER", scope: "Position" },
    });
  });
});

describe("FA-209 #235: MS/TP-Kennung unter BAA", () => {
  test("der zweite Buchstabe beginnt mit B, die Geräteart bleibt A", () => {
    expect(suggestMstpDevice("B", [])).toEqual({ letter: "B", gaDevice: "BBA" });
    expect(suggestMstpDevice("B", ["B", "B"])).toEqual({ letter: "C", gaDevice: "BCA" });
    expect(suggestMstpDevice("B", ["B", "Z"])).toEqual({ letter: "C", gaDevice: "BCA" });
  });
  test("kein erfundener Vorschlag bei vollem Bereich oder ungültiger SPS", () => {
    expect(suggestMstpDevice("A", "BCDEFGHIJKLMNOPQRSTUVWXYZ")).toBeNull();
    expect(suggestMstpDevice("AB", [])).toBeNull();
  });
});

test("FA-205 PR-01 #244 · fortlaufende Buchstaben pro Schrank ohne belegte Device Names", () => {
  expect(suggestControllerLetter([], new Set(["A", "D"]))).toEqual({ ok: true, value: "B" });
  expect(suggestControllerLetter(["B"], new Set(["A", "C"]))).toEqual({ ok: true, value: "D" });
  expect(suggestControllerLetter([], new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).ok).toBe(false);
});
