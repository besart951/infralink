import { describe, expect, test } from "vite-plus/test";
import type {
  B5ImportCatalog,
  B5ReadController,
  B5ReadDevice,
  B5ReadObject,
  CatalogTemplate,
} from "../src/index.ts";
import {
  b5CustomObject,
  b5FileValue,
  deviceDescriptionText,
  isB5MergeField,
  parseB5Iws,
  parseB5GaDevice,
  b5ControllerVlans,
  planB5Import,
} from "../src/index.ts";

test("FA-205, FA-209, PR-02: SPS, Bus und Gerätetyp aus derselben Excel-Kennung lesen", () => {
  expect(parseB5GaDevice("BAA")).toEqual({ ok: true, value: { controller: "B", bus: undefined } });
  expect(parseB5GaDevice("ABB")).toEqual({
    ok: true,
    value: { controller: "A", bus: { letter: "B", deviceTypeLetter: "B" } },
  });
  expect(parseB5GaDevice("AAB")).toEqual({ ok: false, error: "unassigned" });
  for (const value of ["", "A", "AB", "ABBB", "bbb", "B12"]) {
    expect(parseB5GaDevice(value)).toEqual({ ok: false, error: "format" });
  }
});

test("FA-207, FA-209: VLAN am Bus gehört zur SPS, leere Angaben ändern nichts", () => {
  const result = b5ControllerVlans(
    [
      { sheet: "Nord", gaDevice: "ABA", vlan: "00042" },
      { sheet: "Süd", gaDevice: "ABB", vlan: "42" },
      { sheet: "SPS", gaDevice: "AAA" },
      { sheet: "Andere", gaDevice: "BAA", vlan: "4094" },
      { sheet: "Leer", gaDevice: "CAA", vlan: " " },
    ],
    new Map(),
  );
  expect(result.blockers).toEqual([]);
  expect([...result.values]).toEqual([
    ["A", "42"],
    ["B", "4094"],
  ]);
});

test("FA-207, FA-209: gleiche numerische VLAN-ID unabhängig von der Blattreihenfolge im Altformat belassen", () => {
  const sheets = [
    { sheet: "SPS", gaDevice: "AAA", vlan: "00042" },
    { sheet: "Bus", gaDevice: "ABB", vlan: "42" },
  ];
  const previous = new Map([["A", "00042"]]);
  for (const source of [sheets, sheets.toReversed(), sheets.slice(1)]) {
    const result = b5ControllerVlans(source, previous);
    expect(result.blockers).toEqual([]);
    expect(result.values.get("A")).toBe("00042");
  }
  const changed = b5ControllerVlans([{ sheet: "Bus", gaDevice: "ABB", vlan: "0043" }], previous);
  expect(changed.values.get("A")).toBe("43");
  const text = b5ControllerVlans(sheets, new Map([["A", "4.2e1"]]));
  expect(text.values.get("A")).toBe("42");
});

/** Ausschnitt aus dem Referenzprojekt 228 1111 00, Controller BAA (Pflichtenheft Kapitel 8). */
function object(
  values: Partial<B5ReadObject> & Pick<B5ReadObject, "objectName" | "type" | "address">,
): B5ReadObject {
  return {
    description: "",
    textIndividual: "",
    textFix: "",
    stateText: undefined,
    stateTextReference: undefined,
    notificationClass: undefined,
    bmk: undefined,
    gmsVisible: true,
    responsibility: "P",
    refObject: undefined,
    alarmDefinition: undefined,
    hwPoints: {},
    unit: undefined,
    remark: undefined,
    changedAt: undefined,
    changedBy: undefined,
    row: 20,
    ...values,
  };
}

function valve(position: number, withFeedback: boolean): B5ReadDevice {
  const name = `B015_228_2111_BAA_R03Vtl${String(position).padStart(2, "0")}`;
  return {
    name,
    systemPart: "R03",
    apparatus: "Vtl",
    systemPartText: "Raum",
    apparatusText: "Ventil",
    position,
    textIndividual: "1-146",
    responsibility: "P",
    bmk: undefined,
    specification: {},
    changedAt: undefined,
    changedBy: undefined,
    row: 20 + position,
    plant: 2111,
    objects: [
      object({
        objectName: `${name}_AO01`,
        description: "Raum Ventil 1-146 Stellsignal",
        type: "AO",
        address: 1,
        textIndividual: "1-146",
        textFix: "Stellsignal",
        hwPoints: { AO: 1 },
        unit: "%",
      }),
      ...(withFeedback
        ? [
            object({
              objectName: `${name}_AI01`,
              description: "Raum Ventil 1-146 Rückmeldung",
              type: "AI",
              address: 1,
              textIndividual: "1-146",
              textFix: "Rückmeldung",
              hwPoints: { AI: 1 },
              unit: "%",
            }),
          ]
        : []),
    ],
  };
}

const AaaVtlNN: CatalogTemplate = {
  pattern: "AaaVtlNN",
  title: "Ventil",
  version: 2,
  category: "Ventil",
  systemPart: "Aaa",
  apparatus: "Vtl",
  position: "NN",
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
      textFix: "Rückmeldung",
      hwPoints: { AI: 1 },
      unit: "%",
      gmsVisible: true,
      optional: false,
      responsibility: "P",
    },
  ],
};

const catalog: B5ImportCatalog = {
  templates: [AaaVtlNN],
  stateTexts: [],
  combinations: [
    {
      plantCodeRange: { from: 2111, to: 2199 },
      systemPart: "R01",
      apparatus: "Vtl",
      status: "active",
    },
  ],
  projectTemplates: [],
  systemParts: [{ code: "R01", name: "Raum" }],
  apparatus: [{ code: "Vtl", name: "Ventil" }],
};

function controllerWith(devices: ReadonlyArray<B5ReadDevice>): B5ReadController {
  return {
    sheet: "Projekt Controller BAA",
    gaDevice: "BAA",
    cabinetNumber: "228_1111_00",
    deviceName: "B015_228_1111_BAA",
    deviceInstance: 1_501_228,
    description: "Klimazentrale Busgate Süd",
    location: "B15 1-125",
    ipAddress: "10.14.147.111",
    subnetMask: "255.255.255.0",
    gateway: "10.14.147.254",
    iws: "B015",
    buildingGroup: 228,
    firstPlant: 1111,
    plantNames: new Map([[2111, "Raumregulierung"]]),
    devices,
  };
}

/** Umluftheizung ohne Vorlage mit einem BO01, dessen Text-Fix variiert. */
function ulh(position: number, textFix: string): B5ReadDevice {
  const name = `B015_228_2111_BAA_R03Ulh${String(position).padStart(2, "0")}`;
  return {
    ...valve(position, false),
    name,
    apparatus: "Ulh",
    apparatusText: "Umluftheizung",
    objects: [
      object({
        objectName: `${name}_BO01`,
        description: `Raum Umluftheizung 1-146 ${textFix}`,
        type: "BO",
        address: 1,
        textIndividual: "1-146",
        textFix,
        hwPoints: { DO: 1, DI: 1 },
      }),
    ],
  };
}

describe("B5-Import planen (Pflichtenheft 6.2, T-02)", () => {
  test("T-02, PR-06: zwei Excel-Zeilen für ein unbekanntes Gerät und ein bekanntes Gerät mit abweichender zweiter Zeile", () => {
    const first = valve(14, true);
    const second = valve(15, true);
    const plan = planB5Import(
      [
        controllerWith([
          {
            ...first,
            apparatus: "Xyz",
            additionalHeaders: [
              {
                row: 201,
                systemPart: first.systemPart,
                apparatus: "Xyz",
                textIndividual: first.textIndividual,
              },
            ],
          },
          {
            ...second,
            additionalHeaders: [
              {
                row: 202,
                systemPart: second.systemPart,
                apparatus: "Xyz",
                textIndividual: second.textIndividual,
              },
            ],
          },
        ]),
      ],
      catalog,
    );
    expect(plan.b4).toEqual({ unknownRows: 3, unknownDevices: 2, missingPlant: 0 });
    expect(plan.issues.filter((i) => i.message.includes("(PR-06)")).map((i) => i.row)).toEqual([
      first.row,
      201,
      202,
    ]);
    expect(plan.devices).toHaveLength(2);
  });

  test("FA-204, PR-02: aktueller Schrank bestimmt Zielnamen, die Excel-Namen bleiben als Herkunft erhalten", () => {
    const source = valve(14, true);
    const plan = planB5Import([controllerWith([source])], catalog, {
      iws: { letter: "Q", number: 88 },
      buildingGroup: 228,
    });
    expect(plan.devices[0]?.device.name).toBe(source.name);
    expect(plan.devices[0]?.targetDeviceName).toBe("Q088_228_2111_BAA_R03Vtl14");
    expect(plan.devices[0]?.objectNames).toEqual(
      source.objects.map(({ row, objectName }) => ({
        row,
        source: objectName,
        target: objectName.replace("B015", "Q088"),
      })),
    );
  });

  test("IWS-Code aus dem Kopf", () => {
    expect(parseB5Iws("B015")).toEqual({ letter: "B", number: 15 });
    expect(parseB5Iws("B15")).toEqual({ letter: "B", number: 15 });
    expect(parseB5Iws("15")).toBeUndefined();
  });

  test("Gerät wie die Katalogvorlage: keine Variante, keine Abweichung", () => {
    const plan = planB5Import([controllerWith([valve(14, true)])], catalog);
    expect(plan.devices[0]).toMatchObject({
      template: { kind: "catalog", pattern: "AaaVtlNN" },
      objectValues: {},
      b4Known: true,
      systemPartApparatusText: "Raum Ventil",
    });
    expect(plan.variants).toEqual([]);
  });

  test("gleiche fehlende Objekte teilen sich eine Variante (FA-409, FA-410)", () => {
    const plan = planB5Import(
      [controllerWith([valve(14, false), valve(15, false), valve(16, true)])],
      catalog,
    );
    expect(plan.variants).toHaveLength(1);
    expect(plan.variants[0]).toMatchObject({
      pattern: "AaaVtlNN",
      devices: ["B015_228_2111_BAA_R03Vtl14", "B015_228_2111_BAA_R03Vtl15"],
      b4Request: undefined,
    });
    expect(plan.variants[0]?.objects.map((entry) => entry.type)).toEqual(["AO"]);
    expect(plan.devices.map((entry) => entry.template.kind)).toEqual([
      "variant",
      "variant",
      "catalog",
    ]);
  });

  test("vorhandene Projektvorlage mit denselben Objekten wird wiederverwendet", () => {
    const withExisting: B5ImportCatalog = {
      ...catalog,
      projectTemplates: [
        { id: "pt-1", pattern: "AaaVtlNN", variant: 2, objects: AaaVtlNN.objects.slice(0, 1) },
      ],
    };
    const plan = planB5Import([controllerWith([valve(14, false)])], withExisting);
    expect(plan.variants[0]?.existingId).toBe("pt-1");
  });

  test("abweichender Wert wird Abweichung am Gerät (PR-18)", () => {
    const device = valve(14, true);
    const changed: B5ReadDevice = {
      ...device,
      objects: device.objects.map((entry) =>
        entry.type === "AO" ? { ...entry, unit: "V", notificationClass: 98 } : entry,
      ),
    };
    const plan = planB5Import([controllerWith([changed])], catalog);
    expect(plan.devices[0]?.objectValues).toEqual({ AO01: { unit: "V", notificationClass: 98 } });
  });

  test("PR-06, PR-07: auslaufend ist bekannt, eine Kombination nur im fremden Bereich nicht", () => {
    const controller = controllerWith([valve(14, true)]);
    const retiring = planB5Import([controller], {
      ...catalog,
      combinations: catalog.combinations.map((entry) => ({ ...entry, status: "retiring" })),
    });
    expect(retiring.devices[0]?.b4Known).toBe(true);
    expect(retiring.issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining("PR-07"),
    ]);
    const elsewhere = planB5Import([controller], {
      ...catalog,
      combinations: catalog.combinations.map((entry) => ({
        ...entry,
        plantCodeRange: { from: 1111, to: 1399 },
      })),
    });
    expect(elsewhere.devices[0]?.b4Known).toBe(false);
    expect(elsewhere.issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining("PR-06"),
    ]);
  });

  test("neuer Apparat ohne Vorlage: Projektvorlage mit B4-Antrag, PR-06 im Bericht (FA-411)", () => {
    const device = valve(14, true);
    const ulh: B5ReadDevice = {
      ...device,
      name: "B015_228_2111_BAA_R03Ulh01",
      apparatus: "Ulh",
      apparatusText: "Umluftheizung",
      position: 1,
      objects: device.objects.map((entry) => ({
        ...entry,
        objectName: entry.objectName.replace("Vtl14", "Ulh01"),
        description: entry.description.replace("Ventil", "Umluftheizung"),
      })),
    };
    const plan = planB5Import([controllerWith([ulh])], catalog);
    expect(plan.variants[0]).toMatchObject({
      pattern: "AaaUlhNN",
      base: undefined,
      b4Request: { plantCode: 2111, systemPart: "R01", apparatus: "Ulh" },
    });
    expect(plan.devices[0]?.b4Known).toBe(false);
    expect(plan.issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining("PR-06"),
      expect.stringContaining("FA-411"),
    ]);
  });

  test("gleiche Adressen, andere Werte am neuen Objekt: eigene Varianten (Review B5-Import)", () => {
    const plan = planB5Import(
      [controllerWith([ulh(1, "Freigabe"), ulh(2, "Betrieb"), ulh(3, "Freigabe")])],
      catalog,
    );
    expect(plan.variants.map((variant) => [variant.objects[0]?.textFix, variant.devices])).toEqual([
      ["Freigabe", ["B015_228_2111_BAA_R03Ulh01", "B015_228_2111_BAA_R03Ulh03"]],
      ["Betrieb", ["B015_228_2111_BAA_R03Ulh02"]],
    ]);
    expect(plan.devices.map((entry) => entry.objectValues)).toEqual([{}, {}, {}]);
  });

  test("Description ohne Text-Individuell des Geräts, z. B. «(Multistate)»", () => {
    const device = valve(14, true);
    const multistate: B5ReadDevice = {
      ...device,
      textIndividual: "(Multistate)",
      objects: device.objects.map((entry) => ({
        ...entry,
        textIndividual: "",
        description: `Raum Ventil ${entry.textFix}`,
      })),
    };
    expect(deviceDescriptionText(multistate)).toBe("Raum Ventil");
    const plan = planB5Import([controllerWith([multistate])], catalog);
    expect(plan.devices[0]?.objectValues).toEqual({
      AO01: { textIndividual: "" },
      AI01: { textIndividual: "" },
    });
  });
});

describe("Bezeichnung und Grösse aus der Datei (6.2, T-03)", () => {
  test("abweichende Bezeichnung bleibt am Gerät, gleiche gilt als B3", () => {
    const same = valve(14, true);
    const base = valve(15, true);
    const own: B5ReadDevice = {
      ...base,
      apparatusText: "Stellventil",
      objects: base.objects.map((entry) => ({
        ...entry,
        description: entry.description.replace("Ventil", "Stellventil"),
      })),
    };
    const plan = planB5Import([controllerWith([same, own])], catalog);
    expect(plan.devices.map((entry) => [entry.systemPartText, entry.apparatusText])).toEqual([
      [null, null],
      [null, "Stellventil"],
    ]);
  });

  test("T-03, FA-505: abweichendes J/K und Q mit bewusst leerem R bleiben am Objekt", () => {
    const device = valve(14, true);
    const designation = { systemPartText: "Zone", apparatusText: "Regler", prefix: "Raum Klappe" };
    const mixed = {
      ...device,
      objects: device.objects.map((entry) =>
        entry.type === "AI"
          ? {
              ...entry,
              designation,
              textIndividual: "",
              description: "Raum Klappe Rückmeldung",
            }
          : entry,
      ),
    };
    const [entry] = planB5Import([controllerWith([mixed])], catalog).devices;
    expect(entry?.objectValues["AI01"]).toMatchObject({ designation, textIndividual: "" });
    expect(entry?.objectValues["AO01"]).toBeUndefined();
  });

  test("Text der Description gilt vor J/K, damit Speichern die Description nicht ändert", () => {
    const base = valve(16, true);
    // J/K nennen «Ventil», die Description der Datei «Klappenventil».
    const described: B5ReadDevice = {
      ...base,
      objects: base.objects.map((entry) => ({
        ...entry,
        description: entry.description.replace("Ventil", "Klappenventil"),
      })),
    };
    const [entry] = planB5Import([controllerWith([described])], catalog).devices;
    expect(entry?.apparatusText).toBe("Klappenventil");
    expect(entry?.systemPartApparatusText).toBe("Raum Klappenventil");
  });

  test("passt der Text zu keinem Teil, meldet der Import den künftigen Text", () => {
    const base = valve(17, true);
    const odd: B5ReadDevice = {
      ...base,
      objects: base.objects.map((entry) => ({
        ...entry,
        description: entry.description.replace("Raum Ventil", "Zone Klappe"),
      })),
    };
    const plan = planB5Import([controllerWith([odd])], catalog);
    expect(plan.issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("nach dem nächsten Speichern gilt «Raum Ventil»"),
      ]),
    );
  });

  test("Grösse eines Objekts wird Wert am Gerät, nie Teil der Vorlage", () => {
    const device = valve(14, true);
    const sized: B5ReadDevice = {
      ...device,
      objects: device.objects.map((entry) =>
        entry.objectName.endsWith("_AO01") ? { ...entry, size: "KVS 50" } : entry,
      ),
    };
    const [entry] = planB5Import([controllerWith([sized])], catalog).devices;
    expect(entry?.objectValues["AO01"]?.size).toBe("KVS 50");
    expect(entry?.template).toEqual({ kind: "catalog", pattern: "AaaVtlNN" });
  });
});

describe("Abgleich vorhandener Feldgeräte (6.2, ADR 0007)", () => {
  const file = object({
    objectName: "B015_228_2111_BAA_R03Vtl14_AO01",
    type: "AO",
    address: 1,
    textIndividual: "1-146",
    textFix: "Stellsignal",
    hwPoints: { AO: 1 },
    unit: "V",
  });

  test("wählbar sind Objektfelder, nicht die Description", () => {
    expect(isB5MergeField("unit")).toBe(true);
    expect(isB5MergeField("description")).toBe(false);
    expect(isB5MergeField("object")).toBe(false);
  });

  test("Wert aus der Datei; Text-Individuell wie das Gerät wird null (FA-505)", () => {
    expect(b5FileValue(file, "unit", "1-146")).toEqual({ unit: "V" });
    expect(b5FileValue(file, "remark", "1-146")).toEqual({ remark: null });
    expect(b5FileValue(file, "textIndividual", "1-146")).toEqual({ textIndividual: null });
    expect(b5FileValue(file, "textIndividual", "1-147")).toEqual({ textIndividual: "1-146" });
  });

  test("Objekt nur in der Datei wird eigenes Objekt (FA-507)", () => {
    expect(b5CustomObject(file, "1-146")).toMatchObject({
      type: "AO",
      address: 1,
      textFix: "Stellsignal",
      unit: "V",
      hwPoints: { AO: 1 },
      textIndividual: null,
    });
  });
});

test("PR-01 #244 · Gleicher Zielname in zwei Controllerblättern trotz unterschiedlicher GA-Kennung", () => {
  const source = controllerWith([valve(14, true)]);
  const other = {
    ...source,
    sheet: "Projekt Controller CAA",
    gaDevice: "CAA",
    deviceName: "B015_228_1111_CAA",
  };
  // Ein Mandantenschema ohne GA-Baustein macht die Kollision sichtbar.
  const plan = planB5Import([source, other], {
    ...catalog,
    scheme: { separator: "_", segments: ["iws", "buildingGroup", "plant", "deviceTag", "object"] },
  });
  expect(plan.devices.map((entry) => entry.nameCollision)).toEqual([true, true]);
  expect(plan.issues.some((entry) => entry.message.includes("PR-01"))).toBe(true);
});

test("PR-08, PR-09 #243 · Keine neuen Schränke aus widerspruchsfreien, unzulässigen C3-Nummern", () => {
  for (const firstPlant of [1110, 6500]) {
    const header = {
      ...controllerWith([]),
      firstPlant,
      cabinetNumber: `228_${firstPlant}_00`,
      deviceName: `B015_228_${firstPlant}_BAA`,
    };
    const blocked = planB5Import([header], catalog);
    expect(blocked.blockers).toContainEqual(expect.stringMatching(/C3.*PR-0[89]/));
    const known = planB5Import([header], { ...catalog, confirmedCabinet: true });
    expect(known.blockers).toEqual([]);
    expect(known.issues).toContainEqual(expect.objectContaining({ row: 3, severity: "warning" }));
  }
});
