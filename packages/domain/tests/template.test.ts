import { describe, expect, test } from "vite-plus/test";
import type { FieldDeviceNameParts } from "../src/index.ts";
import {
  expandFieldDevice,
  fillPlaceholders,
  isObjectActive,
  resolveReference,
} from "../src/index.ts";
import { aaaPueNN, aaaTemNN } from "./fixtures/templates.ts";

const pump: FieldDeviceNameParts = {
  iws: { letter: "B", number: 15 },
  buildingGroup: 228,
  plant: 3614,
  gaDevice: "AAA",
  systemPart: "Vrl",
  apparatus: "Pue",
  position: 1,
};

const none = new Set<string>();

describe("Vorlage AaaPueNN (FA-401)", () => {
  test("9 Basis- und 5 optionale Objekte (Master V2.2.3)", () => {
    expect(aaaPueNN.objects.filter((object) => !object.optional)).toHaveLength(9);
    expect(aaaPueNN.objects.filter((object) => object.optional)).toHaveLength(5);
  });

  test("ohne Optionen entstehen die 9 Basisobjekte mit Namen und Description", () => {
    const result = expandFieldDevice({
      template: aaaPueNN,
      name: pump,
      systemPartApparatusText: "Vorlauf Pumpe",
      enabledOptionals: none,
      placeholderValues: {},
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.fieldDeviceName).toBe("B015_228_3614_AAA_VrlPue01");
    expect(result.value.objects).toHaveLength(9);
    expect(result.value.objects[0]).toMatchObject({
      objectName: "B015_228_3614_AAA_VrlPue01_BO01",
      description: "Vorlauf Pumpe Freigabe",
      notificationClass: 98,
      origin: "template",
    });
  });

  test("eingeschaltete Option erscheint, ausgeschaltete nicht (FA-504)", () => {
    const enabled = new Set(["BI20"]);
    const result = expandFieldDevice({
      template: aaaPueNN,
      name: pump,
      systemPartApparatusText: "Vorlauf Pumpe",
      enabledOptionals: enabled,
      placeholderValues: {},
    });
    expect(result.ok && result.value.objects.map((object) => object.objectName)).toContain(
      "B015_228_3614_AAA_VrlPue01_BI20",
    );
    const bv20 = aaaPueNN.objects.find((object) => object.type === "BV" && object.address === 20);
    expect(bv20 !== undefined && isObjectActive(bv20, enabled)).toBe(false);
  });
});

describe("Platzhalter (FA-508, PR-15)", () => {
  test("High_Limit = ??? wird High_Limit = 150°C", () => {
    expect(fillPlaceholders("High_Limit = ???", ["150°C"])).toBe("High_Limit = 150°C");
  });

  test("fehlende Werte bleiben offen", () => {
    expect(fillPlaceholders("High_Limit = ???, Low_Limit = ???", ["150°C"])).toBe(
      "High_Limit = 150°C, Low_Limit = ???",
    );
  });

  test("offene Platzhalter werden pro Objekt gelistet", () => {
    const result = expandFieldDevice({
      template: aaaTemNN,
      name: { ...pump, systemPart: "Zul", apparatus: "Tem" },
      systemPartApparatusText: "Zuluft Temperatur",
      enabledOptionals: none,
      placeholderValues: { AI01: { alarmDefinition: ["28", "12"] } },
    });
    expect(result.ok && result.value.openPlaceholders).toEqual([
      {
        address: "AV01",
        field: "alarmDefinition",
        open: 2,
        text: "Alarm = High_Limit = ???, Low_Limit = ???",
      },
    ]);
    expect(result.ok && result.value.objects[0]?.alarmDefinition).toBe(
      "Alarm = High_Limit = 28, Low_Limit = 12",
    );
  });

  test("Einheit pro analogem Objekt (FA-408)", () => {
    expect(aaaTemNN.objects[0]?.unit).toBe("°C");
  });
});

describe("Fehler", () => {
  test("ungültiger Name ergibt PR-02 mit Feldgerät statt Exception", () => {
    const result = expandFieldDevice({
      template: aaaPueNN,
      name: { ...pump, position: 0 },
      systemPartApparatusText: "Vorlauf Pumpe",
      enabledOptionals: none,
      placeholderValues: {},
    });
    expect(result.ok ? undefined : result.error.code).toBe("PR-02");
  });

  test("zu lange Description ergibt PR-03 mit Objektadresse", () => {
    const result = expandFieldDevice({
      template: aaaPueNN,
      name: pump,
      systemPartApparatusText: "x".repeat(245),
      enabledOptionals: none,
      placeholderValues: {},
    });
    expect(result.ok ? undefined : result.error).toMatchObject({ code: "PR-03", address: "BO01" });
  });
});

describe("Ref.Obj. mit Alternativen (PR-13)", () => {
  test("TL01 «AO01/BO01» zeigt beim Ventil mit AO01 auf AO01 wie in der Referenzliste 228 1111 00", () => {
    expect(resolveReference("AO01/BO01", new Set(["AO01", "TL01"]))).toBe("AO01");
    expect(resolveReference("AO01/BO01", new Set(["AO01", "BO01"]))).toBe("AO01/BO01");
    expect(resolveReference("AO01/BO01", new Set(["TL01"]))).toBe("AO01/BO01");
    expect(resolveReference("AI01", new Set())).toBe("AI01");
    expect(resolveReference(undefined, new Set())).toBeUndefined();
  });
});
