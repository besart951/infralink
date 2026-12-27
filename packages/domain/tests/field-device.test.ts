import { describe, expect, test } from "vite-plus/test";
import type {
  CabinetAssignment,
  FieldDeviceNameParts,
  Member,
  ObjectDataTemplate,
} from "../src/index.ts";
import {
  cabinetRole,
  validObjectBmk,
  changedValues,
  editScopesOf,
  normalizeCustomTexts,
  normalizeObjectValues,
  designationText,
  deviceDesignationText,
  withTemplateApparatus,
  materializeDevice,
  objectScope,
  templateCandidates,
  valuesOf,
} from "../src/index.ts";
import { aaaTemNN } from "./fixtures/templates.ts";

test("FA-510: Nur bereits hardwarelose Importobjekte dürfen ihr altes BMK behalten", () => {
  const hw = { hwPoints: { AO: 1 }, bmk: "Y1" };
  const software = { hwPoints: {}, bmk: "Y1" };
  expect(validObjectBmk(hw, undefined)).toBe(true);
  expect(validObjectBmk(software, undefined)).toBe(false);
  expect(validObjectBmk(software, hw)).toBe(false);
  expect(validObjectBmk(software, software)).toBe(true);
  expect(validObjectBmk({ ...software, bmk: "Y2" }, software)).toBe(false);
  expect(validObjectBmk({ ...software, bmk: undefined }, hw)).toBe(true);
});

/** Vorlage AaaVtlNN, Auszug: Stellsignal und Rückmeldung (Referenzprojekt 228 1111 00, BAA). */
const aaaVtlNN: ObjectDataTemplate = {
  pattern: "AaaVtlNN",
  title: "Anlageteil Ventil",
  version: 1,
  objects: [
    {
      type: "AO",
      address: 1,
      textFix: "Stellsignal",
      hwPoints: { AO: 1 },
      unit: "%",
      gmsVisible: true,
      optional: false,
      responsibility: "P",
    },
    {
      type: "AI",
      address: 1,
      textFix: "Rueckmeldung",
      hwPoints: { AI: 1 },
      unit: "%",
      gmsVisible: true,
      optional: true,
      responsibility: "U",
    },
  ],
};

/** T-04: Anlage 2111, Controller B, Raum R03, nach R07Vtl31 die Position 32. */
const roomValve: FieldDeviceNameParts = {
  iws: { letter: "B", number: 15 },
  buildingGroup: 228,
  plant: 2111,
  gaDevice: "BAA",
  systemPart: "R03",
  apparatus: "Vtl",
  position: 32,
};

const catalogTemplates = [
  { pattern: "AaaVtlNN", systemPart: "Aaa", apparatus: "Vtl" },
  { pattern: "AaaVtl02", systemPart: "Aaa", apparatus: "Vtl" },
  { pattern: "SekVtlNN", systemPart: "Sek", apparatus: "Vtl" },
  { pattern: "RNNVtlNN", systemPart: "RNN", apparatus: "Vtl" },
  { pattern: "AaaPueNN", systemPart: "Aaa", apparatus: "Pue" },
];

const empty = new Set<string>();

function room(overrides: Partial<Parameters<typeof materializeDevice>[0]> = {}) {
  return materializeDevice({
    template: aaaVtlNN,
    name: roomValve,
    systemPartApparatusText: "Raum Ventil",
    textIndividual: "1-146",
    enabledOptionals: empty,
    placeholderValues: {},
    objectValues: {},
    customObjects: [],
    ...overrides,
  });
}

describe("Vorlage wählen (FA-501)", () => {
  test("genau passend vor Raum-Vorlage vor allgemeiner «Aaa»; Varianten nach dem Grundmuster", () => {
    expect(templateCandidates(catalogTemplates, "Sek", "Vtl").map((t) => t.pattern)).toEqual([
      "SekVtlNN",
      "AaaVtlNN",
      "AaaVtl02",
    ]);
    expect(templateCandidates(catalogTemplates, "R03", "Vtl").map((t) => t.pattern)).toEqual([
      "RNNVtlNN",
      "AaaVtlNN",
      "AaaVtl02",
    ]);
    expect(templateCandidates(catalogTemplates, "Zul", "Pue").map((t) => t.pattern)).toEqual([
      "AaaPueNN",
    ]);
  });

  test("Description-Text aus B4: R03 + Vtl = «Raum Ventil»", () => {
    expect(
      designationText(
        [{ code: "R01", name: "Raum" }],
        [{ code: "Vtl", name: "Ventil" }],
        "R03",
        "Vtl",
      ),
    ).toBe("Raum Ventil");
  });

  test("Apparat ohne B3-Eintrag: Name aus der Projektvorlage, nicht der Code (FA-411)", () => {
    const apparatus = [{ code: "Vtl", name: "Ventil" }];
    const ulh = { apparatus: "Ulh", apparatusName: "Umluftheizung" };
    expect(
      designationText(
        [{ code: "R01", name: "Raum" }],
        withTemplateApparatus(apparatus, ulh),
        "R03",
        "Ulh",
      ),
    ).toBe("Raum Umluftheizung");
    expect(
      withTemplateApparatus(apparatus, { apparatus: "Vtl", apparatusName: "Ventil gross" }),
    ).toBe(apparatus);
    // Katalogvorlagen und Varianten mit Basis haben keinen eigenen Apparatnamen: der Code bleibt.
    expect(withTemplateApparatus(apparatus, { apparatus: "Ulh" })).toBe(apparatus);
  });
});

describe("Bezeichnung eines Feldgeräts (Pflichtenheft 6.2, T-03)", () => {
  const systemParts = [
    { code: "R01", name: "Raum" },
    { code: "Aul", name: "Aussenluft" },
  ];
  const apparatus = [{ code: "Dru", name: "Druckfuehler" }];

  test("ohne eigene Bezeichnung gilt B3", () => {
    expect(
      deviceDesignationText(
        systemParts,
        apparatus,
        { systemPart: "Aul", apparatus: "Dru", systemPartText: null, apparatusText: null },
        undefined,
      ),
    ).toBe("Aussenluft Druckfuehler");
  });

  test("die Bezeichnung aus der Datei gilt vor B3, auch für einen Raum R03", () => {
    expect(
      deviceDesignationText(
        systemParts,
        apparatus,
        {
          systemPart: "Aul",
          apparatus: "Dru",
          systemPartText: null,
          apparatusText: "Druckwaechter",
        },
        undefined,
      ),
    ).toBe("Aussenluft Druckwaechter");
    expect(
      deviceDesignationText(
        systemParts,
        apparatus,
        { systemPart: "R03", apparatus: "Dru", systemPartText: null, apparatusText: null },
        undefined,
      ),
    ).toBe("Raum Druckfuehler");
  });
});

describe("Feldgerät materialisieren (FA-503 bis FA-511, T-04)", () => {
  test("T-04: B015_228_2111_BAA_R03Vtl32_AO01 mit Text-Individuell in der Description", () => {
    const result = room();
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.fieldDeviceName).toBe("B015_228_2111_BAA_R03Vtl32");
    expect(result.value.objects).toEqual([
      expect.objectContaining({
        objectName: "B015_228_2111_BAA_R03Vtl32_AO01",
        description: "Raum Ventil 1-146 Stellsignal",
        overrides: [],
      }),
    ]);
  });

  test("Überschreiben markiert das Feld; Option, BMK und Bemerkung zählen nicht als Abweichung", () => {
    const result = room({
      enabledOptionals: new Set(["AI01"]),
      objectValues: {
        AO01: { textFix: "Stellsignal Heizen", gmsVisible: false, bmk: "1020Y2", remark: "neu" },
      },
    });
    expect(result.ok && result.value.objects.map((o) => [o.objectName, o.overrides])).toEqual([
      ["B015_228_2111_BAA_R03Vtl32_AO01", ["textFix", "gmsVisible"]],
      ["B015_228_2111_BAA_R03Vtl32_AI01", []],
    ]);
    expect(result.ok && result.value.objects[0]).toMatchObject({
      description: "Raum Ventil 1-146 Stellsignal Heizen",
      bmk: "1020Y2",
      remark: "neu",
    });
  });

  test("Text-Individuell pro Objekt überschreibt das Gerät (FA-505)", () => {
    const result = room({ objectValues: { AO01: { textIndividual: "1-147" } } });
    expect(result.ok && result.value.objects[0]).toMatchObject({
      description: "Raum Ventil 1-147 Stellsignal",
      overrides: ["textIndividual"],
    });
  });

  test("Platzhalter: High_Limit = ??? wird 150°C; offene sind gelistet (FA-508)", () => {
    const parts = { ...roomValve, systemPart: "Zul", apparatus: "Tem", position: 1 };
    const partial = materializeDevice({
      template: aaaTemNN,
      name: parts,
      systemPartApparatusText: "Zuluft Temperatur",
      enabledOptionals: empty,
      placeholderValues: { AI01: { alarmDefinition: ["150°C"] } },
      objectValues: {},
      customObjects: [],
    });
    expect(partial.ok && partial.value.objects[0]?.alarmDefinition).toBe(
      "Alarm = High_Limit = 150°C, Low_Limit = ???",
    );
    expect(partial.ok && partial.value.openPlaceholders.map((open) => open.address)).toEqual([
      "AI01",
      "AV01",
    ]);
  });

  test("eigenes Objekt ist Abweichung; doppelte Adresse ist PR-12 (FA-507)", () => {
    const custom = room({ customObjects: [{ type: "BV", address: 5, textFix: "Sperre" }] });
    expect(custom.ok && custom.value.objects.at(-1)).toMatchObject({
      objectName: "B015_228_2111_BAA_R03Vtl32_BV05",
      origin: "custom",
      description: "Raum Ventil 1-146 Sperre",
    });
    expect(room({ customObjects: [{ type: "AO", address: 1 }] })).toEqual({
      ok: false,
      error: { code: "PR-12", address: "AO01" },
    });
  });

  test("gespeicherte Werte überstehen eine neue Position (FA-512)", () => {
    const first = room({ objectValues: { AO01: { textFix: "Stellsignal Kuehlen" } } });
    if (!first.ok) {
      throw new Error("erwartet ok");
    }
    const stored = first.value.objects[0];
    if (stored === undefined) {
      throw new Error("Objekt fehlt");
    }
    const moved = room({
      name: { ...roomValve, position: 33 },
      objectValues: { AO01: valuesOf(stored, "1-146") },
    });
    expect(moved.ok && moved.value.objects[0]).toMatchObject({
      objectName: "B015_228_2111_BAA_R03Vtl33_AO01",
      textFix: "Stellsignal Kuehlen",
      overrides: ["textFix"],
    });
  });
});

describe("Gesendeten Stand bereinigen (FA-505, FA-508)", () => {
  test("T-03, PR-14: Teiländerung nur der Einheit behält die B2-Zuordnung des Vorlagenobjekts", () => {
    const state = { stateSource: { reference: 1099 }, stateText: "Aus; Ein" };
    const stored = room({ objectValues: { AO01: state } });
    if (!stored.ok) {
      throw new Error("erwartet ok");
    }
    const edits = normalizeObjectValues({ AO01: { unit: "V" } }, stored.value.objects, "1-146");
    const saved = room({ objectValues: Object.fromEntries(edits) });
    expect(saved.ok && saved.value.objects[0]).toMatchObject({ ...state, unit: "V" });
  });

  test("T-03, PR-14: eigene Objekte behalten bei einer Teiländerung Zustandstext und B2-Nummer", () => {
    const state = { stateSource: { reference: 1099 }, stateText: "Aus; Ein" };
    const stored = room({ customObjects: [{ type: "BI", address: 51, ...state }] });
    if (!stored.ok) {
      throw new Error("erwartet ok");
    }
    const customObjects = normalizeCustomTexts(
      [{ type: "BI", address: 51, remark: "Test" }],
      stored.value.objects,
    );
    const saved = room({ customObjects });
    expect(
      saved.ok && saved.value.objects.find((entry) => entry.origin === "custom"),
    ).toMatchObject({ ...state, remark: "Test" });
  });

  test("T-03, FA-505: Teiländerung behält leeres R, eigenes S und Objektbezeichnung", () => {
    const designation = { systemPartText: "Zone", apparatusText: "Regler", prefix: "Raum Klappe" };
    const stored = room({
      objectValues: { AO01: { designation, textIndividual: "", textFix: "Wert" } },
    });
    if (!stored.ok) {
      throw new Error("erwartet ok");
    }
    const normalized = normalizeObjectValues(
      { AO01: { unit: "%" } },
      stored.value.objects,
      "1-146",
    );
    const saved = room({ objectValues: Object.fromEntries(normalized) });
    expect(saved.ok && saved.value.objects[0]).toMatchObject({
      designation,
      textIndividual: "",
      description: "Raum Klappe Wert",
      unit: "%",
    });
  });

  test("unveränderte Werte ohne Abweichung kommen aus der Vorlage, Überschreibungen bleiben", () => {
    const stored = room({ objectValues: { AO01: { textFix: "Stellsignal Kuehlen" } } });
    if (!stored.ok) {
      throw new Error("erwartet ok");
    }
    const sent = Object.fromEntries(
      stored.value.objects.map((object) => [
        `${object.type}0${object.address}`,
        valuesOf(object, undefined),
      ]),
    );
    const normalized = normalizeObjectValues(
      { AO01: { ...sent["AO01"], textIndividual: "1-146", alarmDefinition: "High_Limit = ???" } },
      stored.value.objects,
      "1-146",
    );
    expect(normalized.get("AO01")).toMatchObject({
      textFix: "Stellsignal Kuehlen",
      textIndividual: null,
      alarmDefinition: "High_Limit = ???",
    });
    const plain = normalizeObjectValues(
      { AO01: { gmsVisible: true, unit: "%" } },
      stored.value.objects,
      "1-146",
    );
    expect(plain.get("AO01")?.gmsVisible).toBeUndefined();
    expect(plain.get("AO01")?.unit).toBe("%");
  });
});

describe("Vorlagen-Update übernehmen (FA-405)", () => {
  test("nur Abweichungen vom alten Vorlagenstand gehen mit, der Rest kommt aus der neuen Vorlage", () => {
    const before = room({});
    const edited = room({
      objectValues: { AO01: { textFix: "Stellsignal Kuehlen", bmk: "1020Y2" } },
    });
    const original = before.ok ? before.value.objects[0] : undefined;
    const stored = edited.ok ? edited.value.objects[0] : undefined;
    if (original === undefined || stored === undefined) {
      throw new Error("Objekt fehlt");
    }
    const kept = changedValues(stored, original, "1-146");
    expect(kept).toMatchObject({ textFix: "Stellsignal Kuehlen", bmk: "1020Y2" });
    expect(kept.unit).toBeUndefined();
    expect(kept.hwPoints).toBeUndefined();
    const newTemplate: ObjectDataTemplate = {
      ...aaaVtlNN,
      version: 2,
      objects: aaaVtlNN.objects.map((object) => ({ ...object, unit: "V" })),
    };
    const updated = room({ template: newTemplate, objectValues: { AO01: kept } });
    expect(updated.ok && updated.value.objects[0]).toMatchObject({
      textFix: "Stellsignal Kuehlen",
      bmk: "1020Y2",
      unit: "V",
      overrides: ["textFix"],
    });
  });
});

describe("Rechte am Feldgerät (Pflichtenheft 2.3)", () => {
  const planner: Member = {
    userId: "u1",
    companyId: "c1",
    companyType: "planner",
    isAdmin: false,
  };
  const open: CabinetAssignment = { projectStatus: "open", phase: "phase-3", access: "edit" };

  test("Rolle aus offenem Projekt; ohne Zuweisung keine Rechte", () => {
    expect(cabinetRole(planner, [open])).toBe("planner");
    expect(cabinetRole(planner, [{ ...open, projectStatus: "closed" }])).toBeUndefined();
    expect(cabinetRole({ ...planner, companyType: "owner" }, [])).toBe("owner");
  });

  test("FA-104, T-07: JSON-Schlüssel in beliebiger Reihenfolge, Alarmwerte bleiben geordnet", () => {
    const state = {
      plantId: "p",
      systemPart: "R03",
      apparatus: "Vtl",
      position: 14,
      roomNumber: "1-146",
      textIndividual: "1-146",
      responsibility: "P" as const,
      enabledOptionals: [],
      bmk: undefined,
      specification: { kind: "Ventil", make: "Test", model: "V1" },
      placeholderValues: {
        AO01: { remark: ["A"], alarmDefinition: ["30", "5"] },
        BO01: { remark: ["B"] },
      },
    };
    const fromApi = {
      ...state,
      specification: { make: "Test", model: "V1", kind: "Ventil" },
      placeholderValues: {
        BO01: { remark: ["B"] },
        AO01: { alarmDefinition: ["30", "5"], remark: ["A"] },
      },
    };
    expect([...editScopesOf(state, fromApi, [], [])]).toEqual([]);
    const swapped = {
      ...fromApi,
      placeholderValues: {
        ...fromApi.placeholderValues,
        AO01: { alarmDefinition: ["5", "30"], remark: ["A"] },
      },
    };
    expect([...editScopesOf(state, swapped, [], [])]).toEqual(["execution-data"]);
    expect([
      ...editScopesOf(
        state,
        { ...fromApi, specification: { ...fromApi.specification, make: "" } },
        [],
        [],
      ),
    ]).toEqual(["execution-data"]);
    expect([...editScopesOf(state, { ...fromApi, placeholderValues: {} }, [], [])]).toEqual([
      "execution-data",
    ]);
  });

  test("Platzhalter ausfüllen ist Ausführungsdaten, eine überschriebene Alarmdefinition ein P-Objekt", () => {
    const alarmTemplate: ObjectDataTemplate = {
      ...aaaVtlNN,
      objects: aaaVtlNN.objects.map((object) => ({
        ...object,
        alarmDefinition: "High_Limit = ???",
      })),
    };
    const state = {
      plantId: "p",
      systemPart: "R03",
      apparatus: "Vtl",
      position: 32,
      roomNumber: "1-146",
      textIndividual: "1-146",
      responsibility: "P" as const,
      enabledOptionals: [],
      bmk: undefined,
      placeholderValues: {},
      specification: {},
    };
    const before = room({ template: alarmTemplate });
    const filled = room({
      template: alarmTemplate,
      placeholderValues: { AO01: { alarmDefinition: ["150°C"] } },
    });
    const forced = room({
      template: alarmTemplate,
      placeholderValues: { AO01: { alarmDefinition: ["150°C"] } },
      objectValues: { AO01: { alarmDefinition: "Alarm aus" } },
    });
    if (!before.ok || !filled.ok || !forced.ok) {
      throw new Error("erwartet ok");
    }
    const after = { ...state, placeholderValues: { AO01: { alarmDefinition: ["150°C"] } } };
    expect([...editScopesOf(state, after, before.value.objects, filled.value.objects)]).toEqual([
      "execution-data",
    ]);
    expect([...editScopesOf(state, after, before.value.objects, forced.value.objects)]).toContain(
      "p-object",
    );
  });

  test("eigener Text-Individuell am Objekt braucht das Objektrecht (FA-505)", () => {
    const state = {
      plantId: "p",
      systemPart: "R03",
      apparatus: "Vtl",
      position: 32,
      roomNumber: "1-146",
      textIndividual: "1-146",
      responsibility: "P" as const,
      enabledOptionals: [],
      bmk: undefined,
      placeholderValues: {},
      specification: {},
    };
    const before = room({});
    const own = room({ objectValues: { AO01: { textIndividual: "Heizgruppe" } } });
    if (!before.ok || !own.ok) {
      throw new Error("erwartet ok");
    }
    expect([...editScopesOf(state, state, before.value.objects, own.value.objects)]).toEqual([
      "p-object",
    ]);
  });

  test("Zuständigkeit bestimmt den Bereich", () => {
    expect(objectScope("P")).toBe("p-object");
    expect(objectScope("U")).toBe("u-object");
  });
});

test("PR-20, FA-104, FA-405, T-30 · Fehlende Nullen in AP–AS ändern weder Objekt noch Vorlagenabweichung", () => {
  const result = room();
  const ao = result.ok ? result.value.objects[0] : undefined;
  if (!ao) {
    throw new Error("Stellsignal fehlt");
  }
  const saved = { ...ao, hwPoints: { DO: 0, AO: 1, DI: 0, AI: 0 } };
  const device = {
    plantId: "2111",
    systemPart: "R03",
    apparatus: "Vtl",
    position: 32,
    roomNumber: "1-146",
    textIndividual: "1-146",
    responsibility: "P" as const,
    enabledOptionals: [],
    bmk: undefined,
    placeholderValues: {},
    specification: {},
  };
  const installed = { ...device, specification: { model: "MV-30" } };
  expect.soft([...editScopesOf(device, installed, [saved], [ao])]).toEqual(["execution-data"]);
  const changes = changedValues(saved, ao, "1-146");
  expect.soft(changes.hwPoints).toBeUndefined();
  const template = {
    ...aaaVtlNN,
    version: 2,
    objects: aaaVtlNN.objects.map((item) =>
      item.type === "AO" ? { ...item, hwPoints: { AO: 1, DI: 1 } } : item,
    ),
  };
  const updated = room({ template, objectValues: { AO01: changes } });
  expect.soft(updated.ok && updated.value.objects[0]?.hwPoints).toEqual({ AO: 1, DI: 1 });
  const moved = { ...ao, hwPoints: { DI: 1 } };
  expect([...editScopesOf(device, device, [saved], [moved])]).toEqual(["p-object"]);
  expect(changedValues(moved, ao, "1-146").hwPoints).toEqual({ DI: 1 });
});
