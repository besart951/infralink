import { describe, expect, test } from "vite-plus/test";
import type { ObjectNameParts } from "../src/index.ts";
import {
  buildDeviceName,
  buildFieldDeviceName,
  buildObjectName,
  controllerGaDevice,
  formatGaDevice,
  formatIwsSegment,
  parseObjectName,
} from "../src/index.ts";

/** Referenzprojekt 228 1111 00, Controller BAA, Ventil R03Vtl14 (Pflichtenheft 3.4). */
const valve: ObjectNameParts = {
  iws: { letter: "B", number: 15 },
  buildingGroup: 228,
  plant: 2111,
  gaDevice: "BAA",
  systemPart: "R03",
  apparatus: "Vtl",
  position: 14,
  objectType: "AO",
  address: 1,
};

describe("formatIwsSegment", () => {
  test("B15 wird zu B015", () => {
    expect(formatIwsSegment({ letter: "B", number: 15 })).toEqual({ ok: true, value: "B015" });
  });

  test("ungültige Werte ergeben PR-02, keine Exception", () => {
    expect(formatIwsSegment({ letter: "b", number: 15 })).toEqual({
      ok: false,
      error: { code: "PR-02", segment: "iws", value: "b15" },
    });
    expect(formatIwsSegment({ letter: "B", number: 1000 }).ok).toBe(false);
  });
});

describe("formatGaDevice", () => {
  test("FA-205, FA-209: SPS-Kennung aus genau einem gültigen Buchstaben, ohne Ersatzwert für ungültige Angaben", () => {
    expect(controllerGaDevice("A")).toBe("AAA");
    expect(controllerGaDevice("B")).toBe("BAA");
    expect(controllerGaDevice("Z")).toBe("ZAA");
    expect(controllerGaDevice("AB")).toBe("");
    expect(controllerGaDevice("")).toBe("");
    expect(formatGaDevice("A", "BB", "").ok).toBe(false);
    expect(formatGaDevice("A", "B", "B")).toEqual({ ok: true, value: "ABB" });
  });
  test("Controller ohne MS/TP-Gerät", () => {
    expect(formatGaDevice("C")).toEqual({ ok: true, value: "CAA" });
  });

  test("MS/TP-Gerät erhält den 2. Buchstaben (FA-209)", () => {
    expect(formatGaDevice("A", "B")).toEqual({ ok: true, value: "ABA" });
  });
});

describe("Namen bilden", () => {
  test("Object Name nach Nummerierungskatalog 1.2", () => {
    expect(buildObjectName(valve)).toEqual({ ok: true, value: "B015_228_2111_BAA_R03Vtl14_AO01" });
  });

  test("Feldgerät endet nach Anlageteil, Apparat und Position", () => {
    expect(buildFieldDeviceName(valve)).toEqual({ ok: true, value: "B015_228_2111_BAA_R03Vtl14" });
  });

  test("Device Name nutzt die erste Anlage des Schaltschranks", () => {
    expect(buildDeviceName({ ...valve, plant: 1111 })).toEqual({
      ok: true,
      value: "B015_228_1111_BAA",
    });
  });

  test("Referenzliste: SGK Automationsstation", () => {
    expect(
      buildObjectName({
        ...valve,
        plant: 1111,
        gaDevice: "AAA",
        systemPart: "Sgk",
        apparatus: "Aut",
        position: 1,
        objectType: "AV",
        address: 2,
      }),
    ).toEqual({ ok: true, value: "B015_228_1111_AAA_SgkAut01_AV02" });
  });

  test("leerer Anlagecode ergibt PR-02 wie im Referenzfehler B015_228__AAA", () => {
    expect(buildObjectName({ ...valve, plant: Number.NaN })).toEqual({
      ok: false,
      error: { code: "PR-02", segment: "plant", value: "NaN" },
    });
  });

  test("FA-101 PR-02 #244 · ohne Zielbaustein entsteht kein leerer Device Name", () => {
    expect(buildDeviceName(valve, { separator: "-", segments: ["plant", "object"] })).toMatchObject(
      { ok: false, error: { code: "PR-02", segment: "gaDevice" } },
    );
  });

  test("ein anderes Mandantenschema mit anderem Trennzeichen", () => {
    const scheme = {
      separator: "-",
      segments: ["buildingGroup", "plant", "gaDevice", "deviceTag", "object"],
    } as const;
    expect(buildObjectName(valve, scheme)).toEqual({
      ok: true,
      value: "228-2111-BAA-R03Vtl14-AO01",
    });
  });
});

describe("parseObjectName", () => {
  test("zerlegt den Namen wieder in seine Teile", () => {
    expect(parseObjectName("B015_228_2111_BAA_R03Vtl14_AO01")).toEqual({ ok: true, value: valve });
  });

  test("leerer Teil ergibt PR-02", () => {
    expect(parseObjectName("B015_228__AAA_SgkAut01_AV01")).toEqual({
      ok: false,
      error: { code: "PR-02", segment: "plant", value: "" },
    });
  });

  test("unbekannter Objekttyp ergibt PR-02", () => {
    expect(parseObjectName("B015_228_2111_BAA_R03Vtl14_XX01").ok).toBe(false);
  });

  test("zu viele Teile ergeben PR-02", () => {
    expect(parseObjectName("B015_228_2111_BAA_R03Vtl14_AO01_X").ok).toBe(false);
  });
});

describe("NC dreistellig = Meldeklasse (Pflichtenheft 3.4)", () => {
  test("NC007 wie in der Referenzliste", () => {
    expect(
      buildObjectName({
        ...valve,
        plant: 1111,
        gaDevice: "AAA",
        systemPart: "Sgk",
        apparatus: "Aut",
        position: 1,
        objectType: "NC",
        address: 7,
      }),
    ).toEqual({
      ok: true,
      value: "B015_228_1111_AAA_SgkAut01_NC007",
    });
  });

  test("NC224 wird gelesen und wieder gebildet", () => {
    const parsed = parseObjectName("B015_228_1111_AAA_SgkAut01_NC224");
    expect(parsed.ok && parsed.value.objectType).toBe("NC");
    expect(parsed.ok && parsed.value.address).toBe(224);
  });

  test("zweistellige NC-Adresse und dreistellige AV-Adresse sind ungültig", () => {
    expect(parseObjectName("B015_228_1111_AAA_SgkAut01_NC07").ok).toBe(false);
    expect(parseObjectName("B015_228_1111_AAA_SgkAut01_AV001").ok).toBe(false);
  });
});

describe("Schema eines anderen Mandanten (FA-101)", () => {
  test("Bilden und Zerlegen ohne IWS-Teil ergeben dieselben Bausteine", () => {
    const scheme = {
      separator: "-",
      segments: ["buildingGroup", "plant", "gaDevice", "deviceTag", "object"],
    } as const;
    const name = buildObjectName(valve, scheme);
    expect(name.ok).toBe(true);
    const parsed = name.ok ? parseObjectName(name.value, scheme) : undefined;
    expect(parsed).toEqual({
      ok: true,
      value: {
        buildingGroup: 228,
        plant: 2111,
        gaDevice: "BAA",
        systemPart: "R03",
        apparatus: "Vtl",
        position: 14,
        objectType: "AO",
        address: 1,
      },
    });
  });
});

test("PR-02 #242 · Nur konkrete Raum- und Zonenkürzel von 01 bis 99 im Namen", () => {
  for (const systemPart of ["R00", "Z00", "RNN", "ZNN"]) {
    expect(buildObjectName({ ...valve, systemPart })).toMatchObject({
      ok: false,
      error: { code: "PR-02", segment: "deviceTag" },
    });
    expect(parseObjectName("B015_228_2111_BAA_" + systemPart + "Vtl14_AO01").ok).toBe(false);
  }
  for (const systemPart of ["R01", "Z99", "Reg", "Zul"]) {
    expect(buildObjectName({ ...valve, systemPart }).ok).toBe(true);
  }
});
