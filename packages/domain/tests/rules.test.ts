import { describe, expect, test } from "vite-plus/test";
import type { ControllerCheckInput, FieldDevice, Finding, RuleId } from "../src/index.ts";
import {
  blockingFindings,
  isBlockingSeverity,
  SEVERITIES,
  checkCabinetRules,
  checkControllerRules,
  checkControllerHeader,
  hasNcAddressConflict,
  checkPlantRules,
  expandFieldDevice,
} from "../src/index.ts";
import { aaaPueNN, aaaTemNN } from "./fixtures/templates.ts";

test("FA-552: Fehlerfilter umfasst Sperren in beiden Phasen und beim Speichern", () => {
  expect(SEVERITIES.filter(isBlockingSeverity)).toEqual([
    "blocks-save",
    "blocks-submit",
    "blocks-submit-phase-3",
    "blocks-submit-phase-5",
  ]);
});

const name = {
  iws: { letter: "B", number: 15 },
  buildingGroup: 228,
  firstPlant: 1111,
  gaDevice: "AAA",
} as const;

function device(overrides: Partial<FieldDevice> = {}): FieldDevice {
  const plant = overrides.plant ?? 3614;
  const systemPart = overrides.systemPart ?? "Vrl";
  const apparatus = overrides.apparatus ?? "Pue";
  const position = overrides.position ?? 1;
  const expanded = expandFieldDevice({
    template: aaaPueNN,
    name: { ...name, plant, systemPart, apparatus, position },
    systemPartApparatusText: "Vorlauf Pumpe",
    enabledOptionals: new Set(),
    placeholderValues: { EE01: { remark: ["10000 h"] } },
  });
  if (!expanded.ok) {
    throw new Error("Testgerät ungültig");
  }
  return {
    plant,
    systemPart,
    apparatus,
    position,
    responsibility: "P",
    bmk: "1020Y2",
    template: { pattern: "AaaPueNN", version: 1 },
    enabledOptionals: [],
    placeholderValues: { EE01: { remark: ["10000 h"] } },
    specification: { supplier: "Grundfos", make: "Magna3", model: "40-120" },
    objects: expanded.value.objects,
    ...overrides,
  };
}

test("PR-17, PR-10: Kopfprüfung braucht weder IWS noch Katalog oder Geräte", () => {
  const { cabinetNumber, header, tenant } = input();
  const findings = checkControllerHeader("BAA", {
    cabinetNumber,
    header: { ...header, subnetMask: "255.0.255.0", gateway: "" },
    tenant,
  });
  expect(findings).toMatchObject([
    { rule: "PR-17", target: { controller: "BAA", field: "gateway" } },
    { rule: "PR-10", target: { controller: "BAA", field: "subnetMask" } },
  ]);
});

function input(overrides: Partial<ControllerCheckInput> = {}): ControllerCheckInput {
  return {
    name,
    cabinetNumber: "228 1111 00",
    header: {
      deviceInstance: 1_500_228,
      description: "Klimazentrale Busgate Süd",
      location: "B15 1-125",
      ipAddress: "010.014.147.110",
      subnetMask: "255.255.255.00",
      gateway: "010.014.147.254",
    },
    fieldDevices: [device()],
    catalog: {
      b4: [
        {
          plantCodeRange: { from: 3611, to: 3699 },
          systemPart: "Vrl",
          apparatus: "Pue",
          status: "active",
        },
        {
          plantCodeRange: { from: 3611, to: 3699 },
          systemPart: "Vrl",
          apparatus: "Old",
          status: "retiring",
        },
        {
          plantCodeRange: { from: 2111, to: 2299 },
          systemPart: "R01",
          apparatus: "Tem",
          status: "active",
        },
      ],
      stateTexts: new Set(["Aus; Aktiv", "Ausgeloest; Normal", "Normal; Wartung", "Aus; Ein"]),
      notificationClasses: new Set([98, 100, 108, 192]),
      templateVersions: new Map([["AaaPueNN", 1]]),
    },
    deviations: new Map(),
    tenant: { deviceInstances: new Set(), ipAddresses: new Set() },
    ...overrides,
  };
}

function rules(findings: ReadonlyArray<Finding>): ReadonlyArray<RuleId> {
  return findings.map((finding) => finding.rule);
}

describe("gültiger Controller", () => {
  test("Referenzdaten ergeben keine Befunde, auch BO01 mit DO + DI (PR-20, Excel führend)", () => {
    const findings = checkControllerRules(input());
    expect(findings).toEqual([]);
    expect(device().objects[0]?.hwPoints).toEqual({ DO: 1, DI: 1 });
  });
});

describe("Objektregeln", () => {
  test("PR-01: doppelter Object Name im Controller (T-06)", () => {
    const findings = checkControllerRules(input({ fieldDevices: [device(), device()] }));
    expect(rules(findings)).toContain("PR-01");
    expect(findings.find((finding) => finding.rule === "PR-01")?.message).toContain(
      "B015_228_3614_AAA_VrlPue01",
    );
  });

  test("PR-02: leerer Anlagecode wie im Referenzfehler", () => {
    const broken = device();
    const objects = broken.objects.map((object, index) =>
      index === 0 ? { ...object, objectName: "B015_228__AAA_VrlPue01_BO01" } : object,
    );
    expect(
      rules(checkControllerRules(input({ fieldDevices: [{ ...broken, objects }] }))),
    ).toContain("PR-02");
  });

  test("PR-03: Description über 250 Zeichen", () => {
    const base = device();
    const objects = base.objects.map((object, index) =>
      index === 0 ? { ...object, description: "x".repeat(251) } : object,
    );
    expect(rules(checkControllerRules(input({ fieldDevices: [{ ...base, objects }] })))).toContain(
      "PR-03",
    );
  });

  test("PR-12: doppelte Adresse und doppelte Instanznummer", () => {
    const base = device();
    const first = base.objects[0];
    if (first === undefined) {
      throw new Error("leer");
    }
    const withDuplicate = { ...base, objects: [...base.objects, first] };
    expect(rules(checkControllerRules(input({ fieldDevices: [withDuplicate] })))).toContain(
      "PR-12",
    );
    const numbered = base.objects.map((object) => ({ ...object, instanceNumber: 1 }));
    const findings = checkControllerRules(
      input({ fieldDevices: [{ ...base, objects: numbered }] }),
    );
    expect(findings.filter((finding) => finding.rule === "PR-12").length).toBeGreaterThan(0);
    const invalid = checkControllerRules(
      input({ fieldDevices: [{ ...base, plant: 0, objects: numbered }] }),
    );
    const deviceName = invalid.find((item) => item.rule === "PR-02" && !item.target.objectName)
      ?.target.fieldDevice;
    expect(deviceName).toBe("VrlPue01");
    expect(invalid.find((item) => item.target.field === "instanceNumber")?.target.fieldDevice).toBe(
      deviceName,
    );
  });

  test("PR-13: Ref.Obj. auf fehlendes Objekt", () => {
    const base = device();
    const objects = base.objects.filter(
      (object) => !(object.type === "AO" && object.address === 1),
    );
    const findings = checkControllerRules(input({ fieldDevices: [{ ...base, objects }] }));
    expect(findings.find((finding) => finding.rule === "PR-13")?.message).toBe(
      "Ref.Obj. AO01 existiert im Feldgerät nicht.",
    );
  });

  test("PR-13: Alternativen «AO01/BO01» genügen, wenn eine vorhanden ist", () => {
    const base = device();
    const withAlternative = base.objects.map((object, index) =>
      index === 0 ? { ...object, refObject: "AO01/BO01" } : object,
    );
    const ok = checkControllerRules(
      input({ fieldDevices: [{ ...base, objects: withAlternative }] }),
    );
    expect(ok.filter((finding) => finding.rule === "PR-13")).toEqual([]);
    const missing = withAlternative.map((object, index) =>
      index === 0 ? { ...object, refObject: "BO07/BI07" } : object,
    );
    const findings = checkControllerRules(input({ fieldDevices: [{ ...base, objects: missing }] }));
    expect(findings.find((finding) => finding.rule === "PR-13")?.message).toBe(
      "Ref.Obj. BO07/BI07 existiert im Feldgerät nicht.",
    );
  });

  test("PR-14: Zustandstext nicht in B2, Meldeklasse nicht in B3", () => {
    const base = device();
    const objects = base.objects.map((object, index) =>
      index === 0 ? { ...object, stateText: "Zu; Auf", notificationClass: 77 } : object,
    );
    const findings = checkControllerRules(input({ fieldDevices: [{ ...base, objects }] }));
    expect(findings.filter((finding) => finding.rule === "PR-14")).toHaveLength(2);
  });

  test("PR-14: «-; -; …» aus der Excel-Liste gilt als kein Zustandstext", () => {
    const base = device();
    const objects = base.objects.map((object, index) =>
      index === 0 ? { ...object, stateText: "-; -; -; -" } : object,
    );
    expect(
      rules(checkControllerRules(input({ fieldDevices: [{ ...base, objects }] }))),
    ).not.toContain("PR-14");
  });

  test("PR-20: negative Anzahl HW-Punkte", () => {
    const base = device();
    const objects = base.objects.map((object, index) =>
      index === 0 ? { ...object, hwPoints: { DO: -1 } } : object,
    );
    expect(rules(checkControllerRules(input({ fieldDevices: [{ ...base, objects }] })))).toContain(
      "PR-20",
    );
  });
});

function withNc(address: number, notificationClass?: number) {
  const base = device();
  const first = base.objects[0];
  if (first === undefined) {
    throw new Error("leer");
  }
  const nc = {
    ...first,
    type: "NC" as const,
    address,
    notificationClass,
    refObject: undefined,
    hwPoints: {},
    objectName: `B015_228_3614_AAA_VrlPue01_NC${String(address).padStart(3, "0")}`,
  };
  return input({ fieldDevices: [{ ...base, objects: [...base.objects, nc] }] });
}

describe("NC-Objekte: Adresse = Meldeklasse (PR-14)", () => {
  test("PR-14 – eine leere NC-Zuordnung sowie unabhängige Adressen anderer Typen sind zulässig", () => {
    const nc = { type: "NC", address: 98 } as const;
    expect(hasNcAddressConflict(nc, 98)).toBe(false);
    expect(hasNcAddressConflict(nc, 0)).toBe(true);
    expect(hasNcAddressConflict(nc, undefined)).toBe(false);
    expect(hasNcAddressConflict(nc, null)).toBe(false);
    expect(hasNcAddressConflict({ type: "AO", address: 1 }, 98)).toBe(false);
  });

  test("NC098 mit Meldeklasse 98 ist gültig", () => {
    expect(checkControllerRules(withNc(98, 98))).toEqual([]);
  });

  test("NC005 ist keine Meldeklasse in B3", () => {
    expect(checkControllerRules(withNc(5))).toMatchObject([
      { rule: "PR-14", target: { field: "address" } },
    ]);
  });

  test("NC098 mit Meldeklasse 100 widerspricht sich", () => {
    expect(checkControllerRules(withNc(98, 100))).toMatchObject([
      { rule: "PR-14", target: { field: "notificationClass" } },
    ]);
  });
});

describe("Feldgeräte- und Phasenregeln", () => {
  test("PR-06: Kombination fehlt in B4, blockiert das Einreichen", () => {
    const findings = checkControllerRules(input({ fieldDevices: [device({ apparatus: "Sol" })] }));
    expect(rules(findings)).toContain("PR-06");
    expect(rules(blockingFindings(findings, "save"))).not.toContain("PR-06");
    expect(rules(blockingFindings(findings, "submit-phase-3"))).toContain("PR-06");
  });

  test("PR-07: auslaufender B4-Eintrag ist eine Warnung", () => {
    const findings = checkControllerRules(input({ fieldDevices: [device({ apparatus: "Old" })] }));
    expect(findings.find((finding) => finding.rule === "PR-07")?.severity).toBe("warning");
  });

  test("PR-15: offener Platzhalter blockiert Einreichen Phase 5 (T-08)", () => {
    const expanded = expandFieldDevice({
      template: aaaTemNN,
      name: { ...name, plant: 2111, systemPart: "R03", apparatus: "Tem", position: 1 },
      systemPartApparatusText: "Raum Temperatur",
      enabledOptionals: new Set(),
      placeholderValues: {},
    });
    if (!expanded.ok) {
      throw new Error("ungültig");
    }
    const temperature: FieldDevice = {
      ...device({ plant: 2111, systemPart: "R03", apparatus: "Tem" }),
      roomNumber: "1-146",
      template: { pattern: "AaaTemNN", version: 1 },
      objects: expanded.value.objects,
    };
    const findings = checkControllerRules(input({ fieldDevices: [temperature] }));
    expect(rules(blockingFindings(findings, "submit-phase-5"))).toContain("PR-15");
    expect(rules(blockingFindings(findings, "submit-phase-3"))).not.toContain("PR-15");
  });

  test("PR-16: Raum-Anlageteil ohne Raum-Nr.", () => {
    const room = device({ plant: 2111, systemPart: "R03", apparatus: "Tem" });
    expect(
      rules(
        blockingFindings(checkControllerRules(input({ fieldDevices: [room] })), "submit-phase-3"),
      ),
    ).toContain("PR-16");
  });

  test("PR-17: Spezifikation und BMK fehlen bei HW-Punkten", () => {
    const bare = device({ specification: {}, bmk: undefined });
    const findings = checkControllerRules(input({ fieldDevices: [bare] }));
    expect(findings.filter((finding) => finding.rule === "PR-17")).toHaveLength(4);
    expect(blockingFindings(findings, "save")).toEqual([]);
  });

  test("PR-17: BMK an allen HW-Objekten genügt (FA-510)", () => {
    const base = device({ bmk: undefined });
    const objects = base.objects.map((object) => ({ ...object, bmk: "1020Y2" }));
    expect(
      rules(checkControllerRules(input({ fieldDevices: [{ ...base, objects }] }))),
    ).not.toContain("PR-17");
  });

  test("PR-17: leere Kopfdaten wie bei CAA (Device Description «  »)", () => {
    const header = { ...input().header, description: " " };
    expect(checkControllerRules(input({ header }))).toMatchObject([
      { rule: "PR-17", severity: "blocks-submit-phase-5", target: { field: "description" } },
    ]);
  });

  test("PR-15: Platzhalter in der Bemerkung", () => {
    const base = device({ placeholderValues: {} });
    const objects = base.objects.map((object) =>
      object.type === "EE" ? { ...object, remark: "Instandhaltungsmeldung bei ???" } : object,
    );
    expect(checkControllerRules(input({ fieldDevices: [{ ...base, objects }] }))).toMatchObject([
      { rule: "PR-15", target: { field: "remark" } },
    ]);
  });

  test("PR-01: zwei Feldgeräte mit gleichem Namen auch ohne Objekte (T-06)", () => {
    const empty = device({ objects: [] });
    expect(rules(checkControllerRules(input({ fieldDevices: [empty, empty] })))).toEqual(["PR-01"]);
  });

  test("Controller mit Doublette ist in keiner Phase einreichbar (FA-702)", () => {
    const empty = device({ objects: [] });
    const findings = checkControllerRules(input({ fieldDevices: [empty, empty] }));
    expect(rules(blockingFindings(findings, "submit-phase-3"))).toEqual(["PR-01"]);
    expect(rules(blockingFindings(findings, "submit-phase-5"))).toContain("PR-01");
  });

  test("PR-18: Verweis auf das tatsächliche Objekt der Abweichung", () => {
    const deviations = new Map([
      [
        "B015_228_3614_AAA_VrlPue01",
        [
          {
            kind: "overridden",
            address: "BO01",
            field: "textFix",
            templateValue: "Start",
            value: "Freigabe",
          } as const,
        ],
      ],
    ]);
    expect(checkControllerRules(input({ deviations }))).toMatchObject([
      {
        rule: "PR-18",
        target: { objectName: "B015_228_3614_AAA_VrlPue01_BO01", field: "textFix" },
      },
    ]);
  });
  test("PR-18: doppelte Adresse bleibt beim Gerät", () => {
    const base = device();
    const deviations = new Map([
      ["B015_228_3614_AAA_VrlPue01", [{ kind: "custom-object", address: "BO01" } as const]],
    ]);
    const findings = checkControllerRules(
      input({
        deviations,
        fieldDevices: [{ ...base, objects: [...base.objects, ...base.objects] }],
      }),
    );
    expect(findings.find((entry) => entry.rule === "PR-18")?.target).toMatchObject({
      objectName: undefined,
      fieldDevice: "B015_228_3614_AAA_VrlPue01",
    });
  });

  test("PR-18: Abweichungen sind Warnungen", () => {
    const deviations = new Map([
      ["B015_228_3614_AAA_VrlPue01", [{ kind: "custom-object", address: "AV50" } as const]],
    ]);
    const findings = checkControllerRules(input({ deviations }));
    expect(findings).toMatchObject([{ rule: "PR-18", severity: "warning" }]);
  });

  test("PR-19: veraltete Vorlage ist ein Hinweis", () => {
    const catalog = { ...input().catalog, templateVersions: new Map([["AaaPueNN", 2]]) };
    expect(checkControllerRules(input({ catalog }))).toMatchObject([
      { rule: "PR-19", severity: "hint" },
    ]);
  });
});

describe("Controllerregeln", () => {
  test("PR-09: Device Instance im Mandanten vergeben", () => {
    const tenant = { deviceInstances: new Set([1_500_228]), ipAddresses: new Set<string>() };
    expect(rules(checkControllerRules(input({ tenant })))).toEqual(["PR-09"]);
  });

  test.each(["gateway", "ipAddress"] as const)(
    "PR-10: Maske bei leerem Feld %s prüfen",
    (field) => {
      const header = { ...input().header, subnetMask: "255.0.255.0", [field]: "" };
      expect(checkControllerRules(input({ header }))).toContainEqual(
        expect.objectContaining({
          rule: "PR-10",
          severity: "blocks-save",
          target: expect.objectContaining({ field: "subnetMask" }),
        }),
      );
    },
  );
  test("PR-11: gültige IP auch ohne Gateway vergleichen, leere und ungültige Angaben auslassen", () => {
    const tenant = {
      deviceInstances: new Set<number>(),
      ipAddresses: new Set(["10.14.147.110", "", "10.14.147.300"]),
    };
    const warnings = (ipAddress: string) =>
      checkControllerRules(
        input({
          header: { ...input().header, ipAddress, gateway: "" },
          tenant,
        }),
      ).filter((finding) => finding.rule === "PR-11");
    expect(warnings("010.014.147.110")).toMatchObject([
      { severity: "warning", target: { field: "ipAddress" } },
    ]);
    expect(warnings("")).toHaveLength(0);
    expect(warnings("10.14.147.300")).toHaveLength(0);
  });

  test("PR-10 und PR-11: Netzwerk", () => {
    const header = { ...input().header, gateway: "10.14.148.1" };
    const tenant = { deviceInstances: new Set<number>(), ipAddresses: new Set(["10.14.147.110"]) };
    expect(rules(checkControllerRules(input({ header, tenant })))).toEqual(["PR-10", "PR-11"]);
    const invalid = { ...input().header, ipAddress: "10.14.147.300" };
    expect(checkControllerRules(input({ header: invalid }))).toMatchObject([
      { rule: "PR-10", severity: "blocks-save" },
    ]);
  });

  test("PR-09: Device Instance ausserhalb des BACnet-Bereichs", () => {
    const header = { ...input().header, deviceInstance: 4_200_228 };
    expect(rules(checkControllerRules(input({ header })))).toEqual(["PR-09"]);
  });

  test("PR-10: ungültige IP auch bei leerem Gateway (blockiert Speichern)", () => {
    const header = { ...input().header, ipAddress: "999.1.1.1", gateway: "" };
    const findings = checkControllerRules(input({ header }));
    expect(findings).toMatchObject([
      { rule: "PR-17", target: { field: "gateway" } },
      { rule: "PR-10", severity: "blocks-save", target: { field: "ipAddress" } },
    ]);
  });

  test("PR-01: doppeltes Feldgerät ergibt einen Befund, nicht einen pro Objekt", () => {
    const findings = checkControllerRules(input({ fieldDevices: [device(), device()] }));
    expect(findings.filter((finding) => finding.rule === "PR-01")).toHaveLength(1);
  });

  test("PR-21: Controller ohne Schaltschrank", () => {
    expect(rules(checkControllerRules(input({ cabinetNumber: undefined })))).toEqual(["PR-21"]);
  });
});

describe("Struktur (PR-04, PR-05, PR-08, PR-09)", () => {
  test("Bezeichnung zu lang, mit Komma", () => {
    expect(
      rules(checkCabinetRules({ number: "228 1111 00", name: `${"x".repeat(40)},` }, new Set())),
    ).toEqual(["PR-04", "PR-05"]);
  });

  test("Schaltschrank-Nr. doppelt", () => {
    expect(
      rules(
        checkCabinetRules(
          { number: "228 1111 00", name: "Klimazentrale" },
          new Set(["228 1111 00"]),
        ),
      ),
    ).toEqual(["PR-09"]);
  });

  test("Schaltschrank-Nr. doppelt in anderer Schreibweise (228_1111_00)", () => {
    expect(
      rules(
        checkCabinetRules(
          { number: "228 1111 00", name: "Klimazentrale" },
          new Set(["228_1111_00"]),
        ),
      ),
    ).toEqual(["PR-09"]);
  });

  test("Anlagenummer mit 0", () => {
    expect(
      checkPlantRules({ buildingGroup: 228, code: 2101, name: "Raumautomation" }, [
        { from: 2111, to: 2299 },
      ]),
    ).toMatchObject([{ rule: "PR-08", message: "Anlagenummer 2282101 enthält eine 0." }]);
  });
});

test("PR-17 #243 · Reine B-PAT-Hinweise erfüllen keine Pflichtfelder", () => {
  const source = input();
  for (const placeholder of [" (B-PAT) ", "(B-PAT) / Bez. Anlagendatenbank", "???", "#N/A"]) {
    const findings = checkControllerHeader("BAA", {
      ...source,
      header: { ...source.header, description: placeholder, location: placeholder },
    });
    expect(findings.filter((x) => x.rule === "PR-17").map((x) => x.target.field)).toEqual([
      "description",
      "location",
    ]);
  }
  const valid = checkControllerHeader("BAA", {
    ...source,
    header: { ...source.header, description: "B-PAT Verteilung Nord", location: "UG01" },
  });
  expect(valid.filter((x) => x.rule === "PR-17")).toEqual([]);
});
