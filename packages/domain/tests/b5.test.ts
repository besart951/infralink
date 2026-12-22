import { describe, expect, test } from "vite-plus/test";
import type { B5Controller, B5Device, B5Object, B5Row } from "../src/index.ts";
import {
  auditB5Counters,
  b5ControllerRows,
  captureB5Reference,
  referenceRows,
  b2ReferenceLookup,
  b5Csv,
  b5FileName,
  b5FromJson,
  b5ToJson,
  catalogSheets,
  columnIndex,
  NO_STATE_TEXT,
  readB5ControllerSheet,
  withoutLeadingZeros,
} from "../src/index.ts";

/** Ausschnitt aus dem Referenzprojekt 228 1111 00, Controller BAA (Pflichtenheft Kapitel 8). */
const CHANGED = new Date("2023-06-15T08:42:59.000Z");

function object(
  values: Partial<B5Object> & Pick<B5Object, "objectName" | "type" | "address">,
): B5Object {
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
    changedAt: CHANGED,
    changedBy: "SPAU0027",
    ...values,
  };
}

const automation: B5Device = {
  name: "B015_228_1111_BAA_SgkAut02",
  systemPart: "Sgk",
  apparatus: "Aut",
  systemPartText: "SGK",
  apparatusText: "Automationsstation",
  position: 2,
  textIndividual: "",
  responsibility: "P",
  bmk: undefined,
  specification: {},
  changedAt: CHANGED,
  changedBy: "SPAU0027",
  objects: [
    object({
      objectName: "B015_228_1111_BAA_SgkAut02_BV01",
      description: "SGK Automationsstation SPS/ DDC",
      type: "BV",
      address: 1,
      textFix: "SPS/ DDC",
      stateText: "Normal; Fehler",
      stateTextReference: 1403,
      notificationClass: 98,
      alarmDefinition: "Alarm = Active",
      remark: "Einmalig pro Automationsstation",
    }),
    object({
      objectName: "B015_228_1111_BAA_SgkAut02_NC007",
      description: "SGK Automationsstation NC007 Alarm mit Bereitschaftsdienst",
      type: "NC",
      address: 7,
      textFix: "NC007 Alarm mit Bereitschaftsdienst",
      notificationClass: 7,
    }),
  ],
};

const valve: B5Device = {
  name: "B015_228_2111_BAA_R03Vtl14",
  systemPart: "R03",
  apparatus: "Vtl",
  systemPartText: "Raum",
  apparatusText: "Ventil",
  position: 14,
  textIndividual: "Decke 1-146",
  responsibility: "P",
  bmk: "2820Y2",
  specification: { make: "Honeywell", model: "M7410C1007", kind: "Ventil 3-Punkt", phases: "24 V" },
  changedAt: CHANGED,
  changedBy: "U108269",
  objects: [
    object({
      objectName: "B015_228_2111_BAA_R03Vtl14_AO01",
      description: "Raum Ventil Decke 1-146 Stellsignal",
      type: "AO",
      address: 1,
      textIndividual: "Decke 1-146",
      textFix: "Stellsignal",
      hwPoints: { AO: 1 },
      unit: "%",
    }),
    object({
      objectName: "B015_228_2111_BAA_R03Vtl14_BO01",
      description: "Raum Ventil Decke 1-146 Freigabe",
      type: "BO",
      address: 1,
      textIndividual: "Decke 1-146",
      textFix: "Freigabe",
      stateText: "Aus; Aktiv",
      stateTextReference: 1012,
      gmsVisible: false,
      hwPoints: { DO: 1, DI: 1 },
    }),
  ],
};

const controller: B5Controller = {
  gaDevice: "BAA",
  cabinetNumber: "228_1111_00",
  deviceName: "B015_228_1111_BAA",
  deviceInstance: 1_501_228,
  description: "Klimazentrale Busgate Süd",
  location: "B15 1-125",
  ipAddress: "010.014.147.111",
  subnetMask: "255.255.255.000",
  gateway: "010.014.147.254",
  iws: "B015",
  buildingGroup: 228,
  firstPlant: 1111,
  plants: [
    { code: 2111, name: "Raumregulierung Busdiensträume", devices: [valve] },
    { code: 1111, name: "Klimazentrale", devices: [automation] },
  ],
};

function at(rows: ReadonlyArray<B5Row>, line: number, letters: string) {
  return rows[line - 1]?.[columnIndex(letters)] ?? null;
}

function blank(): Array<string> {
  return Array.from({ length: columnIndex("BG") + 1 }, () => "");
}

function text(value: B5Row[number]): string {
  if (value === null) {
    return "";
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : value.toISOString();
}

/** Wie aus einer Excel-Datei gelesen: alles Text, Datum als ISO. */
function asText(rows: ReadonlyArray<B5Row>): ReadonlyArray<ReadonlyArray<string>> {
  return rows.map((row) => row.map(text));
}

describe("B5-Export (Pflichtenheft 6.4)", () => {
  const rows = b5ControllerRows(controller);

  test("Kopf: GA-Gerät, Schrank, Device, IP ohne führende Nullen; IWS, Gruppe, Anlage in Q15–Q17", () => {
    expect(at(rows, 2, "C")).toBe("BAA");
    expect(at(rows, 3, "C")).toBe("228_1111_00");
    expect(at(rows, 5, "C")).toBe(1_501_228);
    expect(at(rows, 8, "C")).toBe("10.14.147.111");
    expect(at(rows, 9, "C")).toBe("255.255.255.0");
    expect([at(rows, 15, "Q"), at(rows, 16, "Q"), at(rows, 17, "Q")]).toEqual(["B015", 228, 1111]);
  });

  test("PR-14, T-03: nur passende B2-Nummern, einschliesslich gleichlautender Einträge", () => {
    const reference = b2ReferenceLookup([
      { reference: 13, text: "Aus; Auto; Ein" },
      { reference: 7, text: "Aus; Auto; Ein" },
      { reference: 10, text: "Ein; Auto; Aus" },
    ]);
    expect(reference("Aus; Auto; Ein", 13)).toBe(13);
    expect(reference("Aus; Auto; Ein", 7)).toBe(7);
    expect(reference("Aus; Auto; Ein", 10)).toBe(7);
    expect(reference("Aus; Auto; Ein", 99)).toBe(7);
    expect(reference("Aus; Ein", 10)).toBeUndefined();
    expect(reference(undefined, 10)).toBeUndefined();
  });

  test("FA-553, PR-20: AL, Namensende, Typmarkierungen und HW-Summen unabhängig prüfen", () => {
    const original = rows.map((entry) => [...entry]);
    const row = original[19];
    const totals = original[13];
    if (!row || !totals) {
      throw new Error("Testdaten fehlen");
    }
    expect(auditB5Counters(rows).findings).toEqual([]);
    row[columnIndex("Z")] = 1;
    row[columnIndex("AR")] = 3;
    totals[columnIndex("AB")] = 0;
    const result = auditB5Counters(original);
    expect(result.totals.types.BV).toBe(1);
    expect(result.totals.hw.DI).toBe(4);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 20, kind: "marking" }),
        expect.objectContaining({ row: 14, column: "AB", kind: "type-total" }),
        expect.objectContaining({ row: 14, column: "AR", kind: "hardware-total" }),
      ]),
    );
    row[columnIndex("AL")] = "BI01";
    row[columnIndex("AB")] = "-";
    row[columnIndex("Z")] = "-";
    for (const invalid of [32_768, 1.5, "Text", "0x10"]) {
      row[columnIndex("AR")] = invalid;
      expect(auditB5Counters(original).findings).toContainEqual(
        expect.objectContaining({ column: "AR", kind: "hardware" }),
      );
    }
    row[columnIndex("AR")] = -1;
    expect(auditB5Counters(original).findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 20, kind: "address" }),
        expect.objectContaining({ row: 20, kind: "marking" }),
        expect.objectContaining({ row: 20, column: "AR", kind: "hardware" }),
      ]),
    );
  });

  test("Zeile 14 zählt Objekttypen und HW-Punkte", () => {
    expect(at(rows, 14, "AB")).toBe(1); // BV
    expect(at(rows, 14, "AI")).toBe(1); // NC
    expect(at(rows, 14, "X")).toBe(1); // AO
    expect([
      at(rows, 14, "AP"),
      at(rows, 14, "AQ"),
      at(rows, 14, "AR"),
      at(rows, 14, "AS"),
    ]).toEqual([1, 1, 1, 0]);
    expect(at(rows, 14, "AW")).toBe("Lieferant");
  });

  test("Anlage aus dem Kopf zuerst, weitere Anlagen mit eigenem Block", () => {
    expect(at(rows, 19, "B")).toBe("B015_228_1111_BAA_SgkAut02");
    expect(at(rows, 19, "C")).toBe("SGK Automationsstation  - Sgk | Aut");
    expect(at(rows, 22, "N")).toBe("IWS Code:");
    expect(at(rows, 24, "Q")).toBe(2111);
    expect(at(rows, 24, "R")).toBe("Raumregulierung Busdiensträume");
    expect(at(rows, 25, "C")).toBe("Raum Ventil Decke 1-146 - R03 | Vtl");
    expect(at(rows, 25, "AX")).toBe("Honeywell");
  });

  test("PR-06, T-03: Spalte M unterscheidet bekannt, unbekannt und fehlenden Katalog", () => {
    for (const value of [true, false, undefined]) {
      const sheet = b5ControllerRows({
        ...controller,
        plants: controller.plants.map((plant) => ({
          ...plant,
          devices: plant.devices.map((device) => ({ ...device, b4Known: value })),
        })),
      });
      expect(at(sheet, 20, "M")).toBe(value ?? null);
      expect(at(sheet, 26, "M")).toBe(value ?? null);
      expect(at(sheet, 25, "M")).toBeNull();
    }
  });

  test("Objektzeile: Typ als 1, sonst «-», GMS «Nein», Einheit in AT, ohne Zustandstext 16 «-»", () => {
    expect(at(rows, 26, "AL")).toBe("AO01");
    expect(at(rows, 26, "X")).toBe(1);
    expect(at(rows, 26, "W")).toBe("-");
    expect(at(rows, 26, "AT")).toBe("%");
    expect(at(rows, 26, "D")).toBe(NO_STATE_TEXT);
    expect(at(rows, 26, "T")).toBe("Raum Ventil Decke 1-146 Stellsignal".length);
    expect(at(rows, 27, "G")).toBe("Nein");
    expect(at(rows, 27, "AO")).toBe(1012);
    expect(at(rows, 21, "AL")).toBe("NC007");
  });

  test("dieselben Daten ergeben dieselben Zeilen", () => {
    expect(b5ControllerRows(controller)).toEqual(rows);
  });

  test("Dateiname nach Nummerierungskatalog", () => {
    expect(
      b5FileName({ buildingGroup: 228, firstPlant: 1111, suffix: 0 }, "2026-12-07", "xlsx"),
    ).toBe("E_228_1111_42_GA-Objektliste_2026_12_07.xlsx");
    expect(
      b5FileName({ buildingGroup: 42, firstPlant: 1111, suffix: 0 }, "2026-12-07", "xlsx"),
    ).toBe("E_042_1111_42_GA-Objektliste_2026_12_07.xlsx");
    expect(
      b5FileName({ buildingGroup: 228, firstPlant: 6500, suffix: 1 }, "2026-12-07", "xlsx"),
    ).toBe("E_228_6500.01_42_GA-Objektliste_2026_12_07.xlsx");
    expect(withoutLeadingZeros("ungültig")).toBe("ungültig");
  });
});

describe("B5-Import liest, was der Export schreibt (Pflichtenheft 6.2, T-03)", () => {
  test("FA-207, T-03: optionale VLAN-Angabe nur im beschrifteten Kopf lesen, Layout unverändert", () => {
    const rows = asText(b5ControllerRows({ ...controller, description: "VLAN" })).map((row) => [
      ...row,
    ]);
    const read = () => readB5ControllerSheet("Projekt Controller BAA", rows);
    expect(rows[10]?.every((value) => !value)).toBe(true);
    expect(read().controller.vlan).toBeUndefined();
    rows[10] = ["", "", "4094", "Bemerkung", "Schrank 3"];
    expect(read().controller.vlan).toBeUndefined();
    rows[10] = ["", "VLAN-ID:", "4094"];
    expect(read().controller.vlan).toBe("4094");
    rows[10] = ["", " vlan ", ""];
    expect(read().controller.vlan).toBe("");
    rows[10] = ["", "VLAN Name", "Verwaltung"];
    expect(read().controller.vlan).toBeUndefined();
    rows[10] = ["", "VLAN", "7", "VLAN-ID:", "12"];
    expect(read().controller.vlan).toBeUndefined();
    expect(read().issues).toContainEqual(
      expect.objectContaining({
        row: 11,
        severity: "error",
        message: expect.stringContaining("VLAN"),
      }),
    );
  });

  test("Rundlauf: Kopf, Anlagen, Feldgeräte und Objekte", () => {
    const { controller: read, issues } = readB5ControllerSheet(
      "Projekt Controller BAA",
      asText(b5ControllerRows(controller)),
    );
    expect(issues).toEqual([]);
    expect(read).toMatchObject({
      gaDevice: "BAA",
      cabinetNumber: "228_1111_00",
      deviceInstance: 1_501_228,
      ipAddress: "10.14.147.111",
      iws: "B015",
      buildingGroup: 228,
      firstPlant: 1111,
    });
    expect(read.plantNames.get(2111)).toBe("Raumregulierung Busdiensträume");
    expect(read.devices.map((device) => [device.name, device.plant])).toEqual([
      ["B015_228_1111_BAA_SgkAut02", 1111],
      ["B015_228_2111_BAA_R03Vtl14", 2111],
    ]);
    const device = read.devices[1];
    expect(device).toMatchObject({
      systemPart: "R03",
      position: 14,
      textIndividual: "Decke 1-146",
      bmk: "2820Y2",
      specification: valve.specification,
      changedBy: "U108269",
    });
    expect(device?.objects.map(({ row: _line, ...rest }) => rest)).toEqual(valve.objects);
    expect(read.devices[0]?.objects.map(({ row: _line, ...rest }) => rest)).toEqual(
      automation.objects,
    );
  });

  test("T-03: AT trennt die Einheit von Bemerkungen mit Rand-Leerzeichen", () => {
    const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
    const row = rows[25] ?? blank();
    row[columnIndex("AT")] = "  0 - 100 % = 0 - 10 V ";
    const read = () =>
      readB5ControllerSheet("Projekt Controller BAA", rows).controller.devices[1]?.objects[0];
    expect(read()).toMatchObject({ unit: undefined, remark: "  0 - 100 % = 0 - 10 V " });
    row[columnIndex("AT")] = "Alarm";
    expect(read()).toMatchObject({ unit: undefined, remark: "Alarm" });
    row[columnIndex("AT")] = " °C ";
    expect(read()).toMatchObject({ unit: "°C", remark: undefined });
  });

  test("T-03: leeres Q verwirft weder J/K noch den Textanfang aus C", () => {
    const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
    const row = rows[25] ?? blank();
    row[columnIndex("J")] = "Zone";
    row[columnIndex("K")] = "Regler";
    row[columnIndex("Q")] = "";
    row[columnIndex("R")] = "";
    row[columnIndex("S")] = "Wert";
    row[columnIndex("C")] = "Raum Klappe Wert";
    const { controller: read } = readB5ControllerSheet("Projekt Controller BAA", rows);
    expect(read.devices[1]?.objects[0]?.designation).toEqual({
      systemPartText: "Zone",
      apparatusText: "Regler",
      prefix: "Raum Klappe",
      columnQ: "",
    });
  });

  test("Optional-Kopfzeilen, Objekte unter fremdem Gerät, fehlender Anlagecode, #N/A", () => {
    const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
    const optionalHeader = blank();
    optionalHeader[columnIndex("B")] = "B015_228_1111_BAA_SgkAut02";
    optionalHeader[columnIndex("C")] = "Optional SGK Automationsstation";
    // Ein Objekt von SgkAut02 steht unter dem Ventil, wie Zeile 57 im Referenzprojekt.
    const misplaced = [...(rows[19] ?? blank())];
    misplaced[columnIndex("B")] = "B015_228_1111_BAA_SgkAut02_BV03";
    misplaced[columnIndex("AL")] = "BV03";
    const noPlant = blank();
    noPlant[columnIndex("B")] = "B015_228__BAA_AnlSol01";
    noPlant[columnIndex("N")] = "Anl";
    noPlant[columnIndex("O")] = "Sol";
    const broken = [...misplaced];
    broken[columnIndex("B")] = "B015_228_1111_BAA_SgkAut02_BV04";
    broken[columnIndex("AN")] = "#N/A";
    const noPlantObject = [...(rows[25] ?? blank())];
    noPlantObject[columnIndex("B")] = "B015_228_2112_BAA_AnlSol01_AO01";
    const twice = [...(rows[24] ?? blank())];
    rows.splice(21, 0, optionalHeader);
    rows.push(misplaced, noPlant, noPlantObject, broken, twice);
    const { controller: read, issues } = readB5ControllerSheet("Projekt Controller BAA", rows);
    expect(read.devices.map((device) => device.name)).toEqual([
      "B015_228_1111_BAA_SgkAut02",
      "B015_228_2111_BAA_R03Vtl14",
      "B015_228__BAA_AnlSol01",
    ]);
    expect(read.devices[0]?.objects.map((entry) => entry.objectName)).toEqual([
      "B015_228_1111_BAA_SgkAut02_BV01",
      "B015_228_1111_BAA_SgkAut02_NC007",
      "B015_228_1111_BAA_SgkAut02_BV03",
      "B015_228_1111_BAA_SgkAut02_BV04",
    ]);
    // Anlage aus dem Objektnamen, wenn der Name des Feldgeräts keinen Anlagecode hat (T-02).
    expect(read.devices[2]?.plant).toBe(2112);
    expect(issues.map((entry) => [entry.severity, entry.message])).toEqual([
      ["error", "Feldgerät B015_228__BAA_AnlSol01 ohne Anlagecode im Namen (PR-06)"],
      ["warning", "Objekt B015_228_2112_BAA_AnlSol01_AO01 steht unter B015_228__BAA_AnlSol01"],
      ["error", "#N/A in Spalte AN bei B015_228_1111_BAA_SgkAut02_BV04"],
      ["warning", "Feldgerät B015_228_2111_BAA_R03Vtl14 kommt doppelt vor (PR-01)"],
    ]);
  });
});

describe("CSV, Beilagen und JSON (Pflichtenheft 6.4, 6.5, ADR 0005)", () => {
  test("CSV: eine Zeile pro Objekt, Spalte GA-Gerät, Überschriften wie B5", () => {
    const csv = b5Csv([controller]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(5);
    const header = lines[0]?.split(";") ?? [];
    expect(header.slice(0, 3)).toEqual(["GA-Gerät", "BACnet Object Name", "Description"]);
    expect(header).toHaveLength(1 + columnIndex("BG") - columnIndex("B") + 1);
    expect(lines[1]?.startsWith("BAA;B015_228_1111_BAA_SgkAut02_BV01;")).toBe(true);
    expect(b5Csv([controller])).toBe(csv);
  });

  test("Beilagen B2, B3, B4 und Vorlagen als Blätter", () => {
    const sheets = catalogSheets({
      templates: [
        {
          pattern: "AaaVtlNN",
          title: "Ventil",
          version: 1,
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
              gmsVisible: true,
              optional: false,
              responsibility: "P",
            },
          ],
        },
      ],
      stateTexts: [{ reference: 1009, text: "Aus; Ein" }],
      notificationClasses: [{ number: 98, name: "Stoerungen Prio 2", category: "Stoerung" }],
      systemParts: [{ code: "RNN", name: "Raum" }],
      apparatus: [{ code: "Vtl", name: "Ventil" }],
      plantCodeRanges: [],
      combinations: [
        {
          plantCodeRange: { from: 2100, to: 2199 },
          systemPart: "RNN",
          apparatus: "Vtl",
          status: "active",
          origin: "master",
        },
      ],
    });
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      "Definition AT Funktionen",
      "Beilage B2 | Zustandtexte",
      "Beilage B3 | Meldeklassen",
      "Beilage B4 | Bezeichnung",
    ]);
    expect(sheets[0]?.rows[1]?.slice(0, 5)).toEqual([
      "AaaVtlNN",
      "Ventil",
      1,
      "AO01",
      "Stellsignal",
    ]);
    expect(sheets[3]?.rows[1]).toEqual([2100, 2199, "RNN", "Raum", "Vtl", "Ventil"]);
  });

  test("Modell übersteht JSON mit Zeitpunkten", () => {
    expect(JSON.stringify(b5ToJson(controller))).toBe(JSON.stringify(controller));
    expect(b5FromJson(b5ToJson(controller))).toEqual(controller);
  });
});

describe("B5-Lesen: Grenzfälle aus dem Review", () => {
  test("Objekt vor seinem Feldgerät gehört trotzdem zu ihm", () => {
    const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
    // Ventil-Objekt AO01 vor die Zeile des Ventils verschieben.
    const objectRow = rows.splice(25, 1)[0] ?? blank();
    rows.splice(23, 0, objectRow);
    const { controller: read } = readB5ControllerSheet("Projekt Controller BAA", rows);
    expect(read.devices[1]?.objects.map((entry) => entry.objectName)).toContain(
      "B015_228_2111_BAA_R03Vtl14_AO01",
    );
    expect(read.devices[0]?.objects.map((entry) => entry.objectName)).not.toContain(
      "B015_228_2111_BAA_R03Vtl14_AO01",
    );
  });

  test("dreistellige Adresse nur bei NC; Datum nur aus Datumszellen", () => {
    const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
    const wrong = [...(rows[25] ?? blank())];
    wrong[columnIndex("B")] = "B015_228_2111_BAA_R03Vtl14_AO001";
    wrong[columnIndex("AU")] = "07.12.2026 14:30";
    rows.push(wrong);
    const { controller: read } = readB5ControllerSheet("Projekt Controller BAA", rows);
    expect(read.devices.map((device) => device.name)).toContain("B015_228_2111_BAA_R03Vtl14_AO001");
    const changed = read.devices.find((device) => device.name.endsWith("AO001"))?.changedAt;
    expect(changed).toBeUndefined();
  });
});

describe("CSV-Zellen wie B5 (Pflichtenheft 6.5)", () => {
  test("«-» und «-; -; …» bleiben, Formeln werden entschärft", () => {
    const line = b5Csv([controller])
      .split("\r\n")
      .find((entry) => entry.startsWith("BAA;B015_228_2111_BAA_R03Vtl14_AO01;"));
    const cells = line?.split(";") ?? [];
    expect(line).toContain(';"-; -; -; -; -; -; -; -; -; -; -; -; -; -; -; -";');
    // 14 Typspalten, dazu NC, Ref. Nr. und die drei HW-Punkte ohne Wert wie in der Vorlage (T-03).
    expect(cells.filter((entry) => entry === "-")).toHaveLength(19);
    expect(line).not.toContain("'-");
  });
});

describe("Objektzeile wie die Mastervorlage (T-03)", () => {
  test("leere NC, Ref. Nr. und HW-Punkte als «-», Spalte L mit Anlageteil und Apparat", () => {
    const line = b5Csv([controller])
      .split("\r\n")
      .find((entry) => entry.startsWith("BAA;B015_228_2111_BAA_R03Vtl14_AO01;"));
    expect(line).toContain(";R03Vtl;");
    expect(line).not.toContain(";0;");
  });
});

describe("Grösse pro Objekt (Pflichtenheft 3.2, T-03)", () => {
  test("BA der Objektzeile wird geschrieben und wieder gelesen", () => {
    const [plant] = controller.plants;
    const [device] = plant?.devices ?? [];
    const [first, ...rest] = device?.objects ?? [];
    if (plant === undefined || device === undefined || first === undefined) {
      throw new Error("Beispiel fehlt");
    }
    const withSize = {
      ...controller,
      plants: [
        { ...plant, devices: [{ ...device, objects: [{ ...first, size: "KVS 50" }, ...rest] }] },
        ...controller.plants.slice(1),
      ],
    };
    const { controller: read } = readB5ControllerSheet(
      "Projekt Controller BAA",
      asText(b5ControllerRows(withSize)),
    );
    const object = read.devices
      .flatMap((entry) => entry.objects)
      .find((entry) => entry.objectName === first.objectName);
    expect(object?.size).toBe("KVS 50");
  });
});

test("T-02 #243 · Beschrifteten Kopf der Mastervorlage C16–C18 lesen", () => {
  const rows = asText(b5ControllerRows(controller)).map((row) => [...row]);
  rows[14] = [];
  rows[15] = ["", "IWS Code:", "B15", "Anlagebezeichnung"];
  rows[16] = ["", "Gebäudegruppe:", "228"];
  rows[17] = ["", "Anlageart/Laufnummer:", "1111", "Klimazentrale"];
  rows.splice(18, 0, []);
  const result = readB5ControllerSheet("Projekt Controller BAA", rows);
  expect(result.controller).toMatchObject({ iws: "B15", buildingGroup: 228, firstPlant: 1111 });
  expect(result.controller.plantNames.get(1111)).toBe("Klimazentrale");
  expect(result.controller.devices.map((d) => d.plant)).toEqual([1111, 2111]);
  expect(result.issues).toEqual([]);
  // Gemischte Vorlagen kommen mit einem N/Q-Folgeblock vor.
  for (const [label, value] of [
    ["IWS Code:", "B016"],
    ["Gebäudegruppe:", "229"],
  ] as const) {
    const mixed = rows.map((row) => [...row]);
    const repeated = mixed.find((row, i) => i >= 18 && row[columnIndex("N")] === label);
    if (!repeated) {
      throw Error("Folgeblock fehlt");
    }
    repeated[columnIndex("Q")] = value;
    expect(readB5ControllerSheet("BAA", mixed).blockers).toContainEqual(
      expect.stringContaining(value),
    );
  }
  // Der klassische B/C/D-Folgeblock bleibt beim T-03-Export in N/Q/R erhalten.
  const master = rows.map((row, i) =>
    i >= 18 && row[columnIndex("N")]?.endsWith(":")
      ? ["", row[columnIndex("N")] ?? "", row[columnIndex("Q")] ?? "", row[columnIndex("R")] ?? ""]
      : row,
  );
  expect(readB5ControllerSheet("BAA", master).controller.devices.map((d) => d.plant)).toEqual([
    1111, 2111,
  ]);
  const live = b5ControllerRows(controller);
  const reference = captureB5Reference(master, live, new Map());
  expect(reference.notes).toEqual([]);
  const restored = referenceRows(live, reference);
  expect(restored).toHaveLength(live.length);
  expect(restored[16]?.[columnIndex("R")]).toBe("Klimazentrale");
  expect(restored.slice(18).map((r) => r.slice(13, 18))).toEqual(
    live.slice(18).map((r) => r.slice(13, 18)),
  );
});
test("PR-17 #243 · Hinweiswerte aus der Mastervorlage nicht als Kopfdaten importieren", () => {
  const source = {
    ...controller,
    description: "(B-PAT) / Bez. Anlagendatenbank",
    location: "(B-PAT)",
    ipAddress: "(B-PAT)",
    subnetMask: "???",
    gateway: "(B-PAT)",
  };
  const result = readB5ControllerSheet("Projekt Controller BAA", asText(b5ControllerRows(source)));
  expect(result.controller).toMatchObject({
    description: "",
    location: "",
    ipAddress: "",
    subnetMask: "",
    gateway: "",
  });
  expect(result.issues.filter((x) => x.message.includes("PR-17")).map((x) => x.row)).toEqual([
    6, 7, 8, 9, 10,
  ]);
});

test("T-02 PR-02 #243 · Bei parallelen Kopfblöcken C16–C18 auch gegen Q15–Q17 prüfen", () => {
  const original = asText(b5ControllerRows(controller));
  for (const [column, alternate] of [
    [15, "B016"],
    [16, "229"],
    [17, "1112"],
  ] as const) {
    const rows = original.map((row) => [...row]);
    for (const [line, label, value] of [
      [16, "IWS Code:", "B15"],
      [17, "Gebäudegruppe:", "228"],
      [18, "Anlageart/Laufnummer:", "1111"],
    ] as const) {
      const row = rows[line - 1] ?? [];
      row[1] = label;
      row[2] = value;
    }
    expect(readB5ControllerSheet("BAA", rows).blockers).toEqual([]);
    const other = rows[column - 1] ?? [];
    other[columnIndex("Q")] = alternate;
    expect(readB5ControllerSheet("BAA", rows).blockers).toContainEqual(
      expect.stringContaining("Q" + column),
    );
  }
});
