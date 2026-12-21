import { describe, expect, test } from "vite-plus/test";
import {
  cabinetFileNumber,
  formatCabinetNumber,
  lowerThanFirstPlant,
  normalizeIpv4,
  normalizeNetwork,
  normalizeVlan,
  parseCabinetNumber,
  validatePlantNumber,
} from "../src/index.ts";

test("FA-207: VLAN ist optional, für neue Werte gelten dezimale IDs von 1 bis 4094", () => {
  for (const empty of [null, "", "  "]) {
    expect(normalizeVlan(empty)).toEqual({ ok: true, value: null });
  }
  for (const [input, value] of [
    ["1", "1"],
    [" 00042 ", "42"],
    ["4094", "4094"],
  ] as const) {
    expect(normalizeVlan(input)).toEqual({ ok: true, value });
  }
  for (const value of ["0", "4095", "-1", "+1", "0x10", "1e2", "2.5", "VLAN 1", "1 2", "#N/A"]) {
    expect(normalizeVlan(value)).toMatchObject({ ok: false, error: { code: "INVALID_VLAN" } });
  }
  expect(normalizeVlan("GA alt", "GA alt")).toEqual({ ok: true, value: "GA alt" });
  expect(normalizeVlan("GA neu", "GA alt").ok).toBe(false);
  expect(normalizeVlan("0040", "0040")).toEqual({ ok: true, value: "0040" });
  expect(normalizeVlan("", "GA alt")).toEqual({ ok: true, value: null });
});

const ranges = [
  { from: 1111, to: 1399 },
  { from: 2111, to: 2299 },
  { from: 3611, to: 3699 },
];

describe("validatePlantNumber (PR-08)", () => {
  test("228 2111 ist gültig", () => {
    expect(validatePlantNumber(228, 2111, ranges)).toEqual({ ok: true, value: "228 2111" });
  });

  test("Stelle 0 ist ungültig", () => {
    expect(validatePlantNumber(228, 2101, ranges)).toEqual({
      ok: false,
      error: { code: "PR-08", reason: "zero-digit", value: "2282101" },
    });
  });

  test("Anlageart ausserhalb der Bereiche", () => {
    expect(validatePlantNumber(228, 9911, ranges)).toEqual({
      ok: false,
      error: { code: "PR-08", reason: "plant-type-range", plantCode: 9911 },
    });
  });

  test("falsche Länge", () => {
    expect(validatePlantNumber(228, 211, ranges).ok).toBe(false);
  });
});

describe("Schaltschrank-Nummern", () => {
  test("Schreibweisen aus Anlagedatenbank und B5", () => {
    const expected = { ok: true, value: { buildingGroup: 228, firstPlant: 1111, suffix: 0 } };
    expect(parseCabinetNumber("228 1111 00")).toEqual(expected);
    expect(parseCabinetNumber("228_1111_00")).toEqual(expected);
    expect(parseCabinetNumber("228111100")).toEqual(expected);
  });

  test("Medienschrank 228 6500.01", () => {
    expect(parseCabinetNumber("228 6500.01")).toEqual({
      ok: true,
      value: { buildingGroup: 228, firstPlant: 6500, suffix: 1 },
    });
    expect(formatCabinetNumber({ buildingGroup: 228, firstPlant: 6500, suffix: 1 })).toBe(
      "228 6500.01",
    );
  });

  test("Anzeigeform", () => {
    expect(formatCabinetNumber({ buildingGroup: 228, firstPlant: 1111, suffix: 0 })).toBe(
      "228 1111 00",
    );
  });

  test("unbekanntes Format", () => {
    expect(parseCabinetNumber("228-1111").ok).toBe(false);
  });
});

describe("IPv4 (FA-207, PR-10)", () => {
  test("führende Nullen aus der Referenzliste werden entfernt", () => {
    expect(normalizeIpv4("010.014.147.110")).toEqual({ ok: true, value: "10.14.147.110" });
  });

  test("ungültige Adresse", () => {
    expect(normalizeIpv4("10.14.147.256").ok).toBe(false);
    expect(normalizeIpv4("10.14.147").ok).toBe(false);
  });

  test("Referenz-Controller AAA: Gateway im Subnetz", () => {
    expect(
      normalizeNetwork({
        ipAddress: "010.014.147.110",
        subnetMask: "255.255.255.00",
        gateway: "010.014.147.254",
      }),
    ).toEqual({
      ok: true,
      value: {
        ipAddress: "10.14.147.110",
        subnetMask: "255.255.255.0",
        gateway: "10.14.147.254",
        gatewayOutsideSubnet: false,
      },
    });
  });

  test("Gateway ausserhalb des Subnetzes ist nur markiert", () => {
    const result = normalizeNetwork({
      ipAddress: "10.14.147.110",
      subnetMask: "255.255.255.0",
      gateway: "10.14.148.1",
    });
    expect(result.ok && result.value.gatewayOutsideSubnet).toBe(true);
  });

  test("nicht zusammenhängende Subnetzmaske ist ungültig", () => {
    expect(
      normalizeNetwork({
        ipAddress: "10.14.147.110",
        subnetMask: "255.0.255.0",
        gateway: "10.14.147.254",
      }),
    ).toEqual({
      ok: false,
      error: {
        code: "PR-10",
        reason: "invalid-subnet-mask",
        field: "subnetMask",
        value: "255.0.255.0",
      },
    });
  });

  test("ungültiges Gateway wird am Gateway gemeldet", () => {
    const result = normalizeNetwork({
      ipAddress: "10.0.0.1",
      subnetMask: "255.255.255.0",
      gateway: "10.0.0.300",
    });
    expect(result.ok ? undefined : result.error.field).toBe("gateway");
  });
});

describe("Nummerierungskatalog Elektro 2023 (geklärt am 8.12.2026)", () => {
  test("Anlage 6500 der Medienschränke ist trotz 0 gültig, auch ausserhalb der B4-Bereiche", () => {
    expect(validatePlantNumber(228, 6500, [{ from: 6511, to: 6599 }])).toEqual({
      ok: true,
      value: "228 6500",
    });
    expect(validatePlantNumber(228, 6501, [{ from: 6511, to: 6599 }]).ok).toBe(false);
  });

  test("Schrank ohne Elektroschema «228 0000 00»", () => {
    expect(parseCabinetNumber("228 0000 00")).toEqual({
      ok: true,
      value: { buildingGroup: 228, firstPlant: 0, suffix: 0 },
    });
    expect(formatCabinetNumber({ buildingGroup: 228, firstPlant: 0, suffix: 0 })).toBe(
      "228 0000 00",
    );
  });
});

describe("Medienschränke nur Anlageart 6500", () => {
  test("Zusatz .01 bei einer anderen Anlage ist ungültig", () => {
    expect(parseCabinetNumber("228 1111.01").ok).toBe(false);
  });

  test(".00 und Anlagen mit führender 0 sind ungültig", () => {
    expect(parseCabinetNumber("228 6500.00").ok).toBe(false);
    expect(parseCabinetNumber("228 0111 00").ok).toBe(false);
  });
});

describe("Schaltschrank-Nr. und tiefere Anlage (FA-204, geklärt am 9.12.2026)", () => {
  test("tiefere Anlage im normalen Schrank löst die Frage aus", () => {
    expect(lowerThanFirstPlant({ firstPlant: 1112, suffix: 0 }, 1111)).toBe(true);
    expect(lowerThanFirstPlant({ firstPlant: 1111, suffix: 0 }, 2111)).toBe(false);
    expect(lowerThanFirstPlant({ firstPlant: 1111, suffix: 0 }, 1111)).toBe(false);
  });

  test("Medienschrank und Schrank ohne Elektroschema behalten ihre Nr.", () => {
    expect(lowerThanFirstPlant({ firstPlant: 6500, suffix: 1 }, 1111)).toBe(false);
    expect(lowerThanFirstPlant({ firstPlant: 0, suffix: 0 }, 1111)).toBe(false);
  });

  test("Nummer im Dateinamen mit Zusatz beim Medienschrank", () => {
    expect(cabinetFileNumber({ firstPlant: 1111, suffix: 0 })).toBe("1111");
    expect(cabinetFileNumber({ firstPlant: 6500, suffix: 1 })).toBe("6500.01");
    // So steht die Nr. im B5-Kopf (C3) und im Snapshot einer Revision.
    expect(parseCabinetNumber("228_6500.01")).toMatchObject({ ok: true, value: { suffix: 1 } });
  });
});
