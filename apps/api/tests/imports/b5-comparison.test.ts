import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { b5SheetName, columnIndex } from "@infralink/domain";
import readXlsxFile from "read-excel-file/node";
import type TestAgent from "supertest/lib/agent.js";
import { expect, test } from "vite-plus/test";
import { catalogImportReportSchema } from "../../src/catalog/catalog.schemas.ts";
import { cabinetDetailSchema } from "../../src/structure/structure.schemas.ts";
import { writeWorkbook } from "../../src/exports/workbook.ts";
import { fromSwissWallClock } from "../../src/imports/workbook.ts";
import { developmentNameChoices } from "../../src/imports/development-b5-choices.ts";
import { b5ImportReportSchema, importReportSchema } from "../../src/imports/imports.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import { auditEdeExports } from "../exports/ede-audit.ts";
import { exportCabinet } from "../support/export-job.ts";
import type { Harness } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { REFERENCE_PLANTS } from "../support/reference-plants.ts";
import type { Sheet } from "./b5-appendices.ts";
import { auditB4, auditReference } from "./b4-audit.ts";
import { compareSheets, compareWorkbooks } from "./b5-comparison.ts";

const sheet = b5SheetName("AAA");
const device = "B015_228_2111_AAA_R03Vtl14";
const point = device + "_AO01";

function example(...rows: Array<Array<string>>) {
  return [{ sheet, data: [...Array.from({ length: 18 }, () => [""]), ...rows] }];
}

const b4Row = (name: string, apparatus: string) => {
  const cells = ["", name];
  cells[columnIndex("L")] = "R01" + apparatus;
  cells[columnIndex("N")] = "R01";
  cells[columnIndex("O")] = apparatus;
  cells[columnIndex("P")] = "01";
  return cells;
};

test("T-02, PR-06: globaler Treffer, unbekannte Kombination und fehlender Anlagecode getrennt", () => {
  const hierarchy = [
    ...Array.from({ length: 5 }, () => [""]),
    ["", "1111-1399"],
    ["", "1111", "R01", "", "", "Vtl", "", "", "R01Vtl"],
    ["", "2111-2299"],
    ["", "2111", "R01", "", "", "Tem", "", "", "R01Tem"],
  ];
  expect(
    auditB4([], { sourceRows: [["unlesbar"]], masterRows: hierarchy, exportedRows: [] }, [], []),
  ).toBeNull();
  const first = device.replace("R03", "R01");
  const other = first.replace("Vtl", "Tem");
  const rows = [
    ...Array.from({ length: 18 }, () => [""]),
    b4Row(first, "Vtl"),
    b4Row(first + "_AO01", "Vtl"),
    b4Row(first + "_AI01", "Vtl"),
    b4Row(other.replace("2111", ""), "Tem"),
    b4Row(other + "_AI01", "Tem"),
  ];
  const wider = auditB4(
    [
      {
        name: sheet,
        rows: [...rows.slice(0, 18), b4Row(other, "Tem"), b4Row(other + "_AO01", "Tem")],
      },
    ],
    {
      sourceRows: hierarchy,
      masterRows: hierarchy,
      exportedRows: [["2000", "2999", "R01", "Raum", "Tem", "Temperatur"]],
    },
    [],
    [],
  );
  expect(wider?.rangeChanges).toEqual([
    { sheet, line: 19, inSource: "2111-2299", inMaster: "2111-2299", inExport: ["2000-2999"] },
  ]);
  const report = auditB4(
    [{ name: sheet, rows }],
    {
      sourceRows: hierarchy,
      masterRows: hierarchy,
      exportedRows: [
        ["2111", "2299", "R01", "Raum", "Vtl", "Ventil"],
        ["2000", "2999", "R01", "Raum", "Tem", "Temperatur"],
      ],
    },
    [
      { sheet, row: 19, severity: "warning", message: "Kombination fehlt (PR-06)" },
      { sheet, row: 22, severity: "error", message: "ohne Anlagecode (PR-06)" },
    ],
    [
      {
        sheet,
        key: "name:" + first + "_AO01",
        kind: "value",
        column: "M",
        originalLine: 20,
        exportedLine: 30,
        original: true,
        exported: false,
      },
    ],
  );
  expect(report).toMatchObject({
    rangeChanges: expect.arrayContaining([
      { sheet, line: 19, inSource: null, inMaster: null, inExport: ["2111-2299"] },
    ]),
    affected: 2,
    affectedRows: 2,
    unknownRows: 1,
    reported: 2,
    missingPlant: 1,
    unknown: 1,
    unmatched: 0,
    trueToFalse: 1,
    groups: [
      {
        range: "2111-2299",
        systemPart: "R01",
        apparatus: "Vtl",
        devices: 1,
        reported: 1,
        objects: 2,
        trueToFalse: 1,
        globalMatches: 2,
        knownInSourceRange: 0,
      },
    ],
  });
});

test("T-03: verwendete B3- und B4-Schlüssel auf beiden Seiten eindeutig auflösen", () => {
  const row = b4Row(point, "Vtl");
  row[columnIndex("N")] = "R03";
  row[columnIndex("E")] = "0";
  const b3 = "Beilage B3 | Meldeklassen";
  const b4 = "Beilage B4 | Bezeichnung";
  const original = [
    ...example(row),
    {
      sheet: b3,
      data: [
        ["", "Test-\ngruppe"],
        ["", "", "0", "", "Signal\nDetail"],
        ["", "", "1", "", "Ungenutzt"],
      ],
    },
    { sheet: b4, data: [["", "RNN", "Raum", "", "Vtl", "Ventil"]] },
  ];
  const combination = ["1111", "1399", "R01", "Raum", "Vtl", "Ventil"];
  const exported = [
    ...example(row),
    { sheet: b3, data: [["0", "Signal", "Testgruppe"]] },
    { sheet: b4, data: [combination, combination] },
  ];
  const nc = example(["", device + "_NC007"]);
  expect(compareSheets(nc, nc).appendices.notificationClasses.differences).toEqual([
    { key: "7", before: [], after: [] },
  ]);
  const blank = compareSheets(original, [
    ...example(row),
    { sheet: b4, data: [combination, ["2111", "2299", "R01", "Raum", "Vtl", ""]] },
  ]);
  expect(blank.appendices.apparatus.differences).toMatchObject([
    { key: "Vtl", after: ["Ventil", ""] },
  ]);
  const report = compareSheets(original, exported).appendices;
  for (const result of Object.values(report)) {
    expect(result).toEqual({ used: 1, differences: [] });
  }
  const changed = compareSheets(original, [
    ...example(row),
    { sheet: b3, data: [["0", "Signal", "Andere"]] },
    { sheet: b4, data: [combination, ["2111", "2299", "R01", "Zimmer"]] },
  ]).appendices;
  expect(changed.notificationClasses.differences).toMatchObject([{ key: "0" }]);
  expect(changed.systemParts.differences).toMatchObject([
    { key: "R01", after: ["Raum", "Zimmer"] },
  ]);
  expect(compareSheets(original, example(row)).appendices.apparatus.differences).toMatchObject([
    { key: "Vtl", after: [] },
  ]);
});

test("T-03, PR-14: AO auf beiden B2-Blättern auflösen und die Reihenfolge prüfen", () => {
  const row = ["", point, "", "Aus; Auto; Ein"];
  row[columnIndex("AO")] = "25";
  const changed = row.slice();
  changed[columnIndex("AO")] = "45";
  const sheet = "Beilage B2 | Zustandtexte";
  const original = [...example(row), { sheet, data: [["", "25", "Aus", "Auto", "Ein", "-"]] }];
  const equal = compareSheets(original, [
    ...example(changed),
    {
      sheet,
      data: [
        ["Ref. Nummer", "Zustandstext"],
        ["45", "Aus; Auto; Ein"],
      ],
    },
  ]);
  expect(equal.b2.changes).toMatchObject([{ sameSequence: true }]);
  expect(equal.b2.exported.invalid).toEqual([]);
  const reversed = compareSheets(original, [
    ...example(changed),
    {
      sheet,
      data: [
        ["Ref. Nummer", "Zustandstext"],
        ["45", "Ein; Auto; Aus"],
      ],
    },
  ]);
  expect(reversed.b2.changes).toMatchObject([{ sameSequence: false }]);
  expect(reversed.b2.exported.invalid).toMatchObject([{ reference: "45", line: 19 }]);
});

test("T-03: ungeklärte Namen bleiben getrennt, AT, AU und AV werden einzeln ausgewiesen", () => {
  const before = ["", point];
  const after = ["", point];
  for (const [column, left, right] of [
    ["AT", "°C", "°F"],
    ["AU", "2026-01-01", "2026-01-02"],
    ["AV", "AB", "CD"],
  ] as const) {
    before[columnIndex(column)] = left;
    after[columnIndex(column)] = right;
  }
  const original = example(before, ["", device + "_BI01"]);
  const exported = example(after, ["", device + "_BI02"]);
  const report = compareSheets(original, exported);
  expect(report.categories).toEqual({ unit: [0], timestamp: [1], author: [2], identity: [3, 4] });
  expect(report.differences.slice(3).map((entry) => entry.kind)).toEqual(["missing", "added"]);
  before[columnIndex("AT")] = " Bereich";
  after[columnIndex("AT")] = "Bereich";
  expect(compareSheets(original, exported).categories).toMatchObject({ edgeWhitespace: [0] });
  before[columnIndex("AT")] = "Bereich A";
  expect(compareSheets(original, exported).categories).toMatchObject({ remark: [0] });
});

test("FA-553: die Markierungen und Summen beider Dateien separat auswerten", () => {
  const row = ["", point];
  row[columnIndex("AL")] = "AO01";
  row[columnIndex("X")] = "1";
  row[columnIndex("Z")] = "1";
  row[columnIndex("AR")] = "3";
  const corrected = row.slice();
  corrected[columnIndex("Z")] = "-";
  const report = compareSheets(example(row), example(corrected));
  const audit = report.counters[0];
  expect(audit?.original.totals.hw.DI).toBe(3);
  expect(audit?.original.findings).toContainEqual(
    expect.objectContaining({ row: 19, column: "Z", kind: "marking" }),
  );
  expect(audit?.exported.findings.some((item) => item.kind === "marking")).toBe(false);
  expect(report.categories).toEqual({ typeMarker: [0] });
});

test("T-03: Ein Wert in BG, Zeilenverschiebung und Optional-Kopfzeile", () => {
  const row = ["", point, "Optionaler Messwert"];
  row[columnIndex("BG")] = "vorher";
  const changed = row.slice();
  changed[columnIndex("BG")] = "nachher";
  const report = compareSheets(
    example(["", device], ["", device, "Optional"], row),
    example(changed, ["", device]),
  );
  expect(report.counts).toEqual([{ sheet, original: 1, exported: 1 }]);
  expect(report.differences).toEqual([
    {
      sheet,
      key: "name:" + point,
      kind: "value",
      column: "BG",
      originalLine: 21,
      exportedLine: 19,
      original: "vorher",
      exported: "nachher",
    },
  ]);
});

test("T-03: Doppelte, fehlende und neue Namen bleiben sichtbar", () => {
  const report = compareSheets(
    example(["", point], ["", point, "Alt"], ["", device]),
    example(["", point], ["", point, "Neu"], ["", device + "X"]),
  );
  expect(report.differences.map((d) => d.kind)).toEqual([
    "missing",
    "duplicate",
    "missing",
    "added",
    "duplicate",
    "added",
    "missing",
    "added",
  ]);
  expect(report.differences.every((d) => d.originalLine === null || d.exportedLine === null)).toBe(
    true,
  );
  expect(compareSheets(example(["", "", "Alt"]), example(["", "", "Neu"])).categories).toEqual({
    unnamed: [0, 1],
  });
  expect(
    compareSheets(example(["", point]), [
      { sheet: b5SheetName("BAA"), data: example(["", point])[0]?.data ?? [] },
    ]).differences.map((d) => d.kind),
  ).toEqual(["sheet", "missing", "sheet", "added"]);
});

test("T-03 #122 #212: Herkunft beweist alle Zellen. Eine andere BMK, ein fehlendes Ziel oder eine kopierte Quellzeile fallen auf", () => {
  const a = ["", device, "Ventil", "", "", "01"],
    b = ["", device, "Zweites Ventil", "", "", "02"];
  const empty = ["", "", "Stempel"];
  const source = example(a, b, empty);
  const notes = {
    sheet: "Referenzausgabe",
    data: [
      ["AAA", 19, "Doppelter Name", device],
      ["AAA", 20, "Doppelter Name", device],
      ["AAA", 21, "Ohne Namen", ""],
    ],
  };
  const originals = [
    ["Kopf"],
    ["AAA / 19", ...a.slice(1)],
    ["AAA / 20", ...b.slice(1)],
    ["AAA / 21", ...empty.slice(1)],
  ];
  const check = (details = originals, live = [a]) =>
    compareSheets(source, [...example(...live), notes, { sheet: "Quellzeilen", data: details }]);
  expect(check().differences).toHaveLength(5);
  expect(check().proof).toMatchObject({ verifiedRows: 3, unresolved: [] });
  expect(
    check(originals.map((row) => row.map((value) => (value === "02" ? "03" : value)))).proof
      .unresolved.length,
  ).toBeGreaterThan(0);
  expect(check(originals, []).proof.unresolved.length).toBeGreaterThan(0);
  expect(check([...originals, originals[1] ?? []]).proof.unresolved.length).toBeGreaterThan(0);
  expect(check(originals, [b]).proof.unresolved.length).toBeGreaterThan(0);
});

test("T-03: Nur IP-Kopfwerte normalisieren, Geräte und Leerzeichen prüfen", () => {
  const a = example(["", device, "Ventil "]);
  const b = example(["", device, "Ventil"]);
  for (const [sheets, ip] of [
    [a, "010.002.003.004"],
    [b, "10.2.3.4"],
  ] as const) {
    for (const tab of sheets) {
      tab.data[7] = ["", "IP-Adresse:", ip];
      tab.data[3] = ["", "Device Name:", ip];
    }
  }
  expect(compareSheets(a, b).differences.map((d) => d.originalLine)).toEqual([4, 19]);
});

test("T-03: XLSX mit Datumszelle und einem geänderten Wert erkennen", async () => {
  const workbook = (text: string) =>
    writeWorkbook([
      {
        name: sheet,
        controller: true,
        rows: [
          [null, "Kopf", new Date("2026-01-09T10:00:00Z")],
          ...Array.from({ length: 17 }, () => [null]),
          [null, point, text],
        ],
      },
    ]);
  const original = await workbook("Ventil ");
  const exported = await workbook("Ventil");
  const report = await compareWorkbooks(original, exported);
  expect(report.differences).toEqual([
    {
      sheet,
      key: "name:" + point,
      kind: "value",
      originalLine: 19,
      exportedLine: 19,
      column: "C",
      edgeWhitespace: true,
      original: "Ventil ",
      exported: "Ventil",
    },
  ]);
});

const plant = (code: string, text: string) => {
  const row = ["", ""];
  row[columnIndex("N")] = "Anlageart/Laufnummer:";
  row[columnIndex("Q")] = code;
  row[columnIndex("R")] = text;
  return row;
};
const dateSheet = (ms: number) => [{ sheet, data: [[null, "Datum", new Date(ms)]] }];

test("T-03: Anlagenköpfe nach Q zuordnen", () => {
  const first = plant("2111", "Erste");
  const before = example(first, plant("2112", "Zweite"));
  const after = example(plant("2112", "Neu"), first);
  expect(compareSheets(before, after).differences).toMatchObject([
    { column: "R", originalLine: 20, exportedLine: 19, original: "Zweite", exported: "Neu" },
  ]);
});

test("T-03: Datumswerte sekundengenau vergleichen", () => {
  expect(compareSheets(dateSheet(999), dateSheet(1000)).differences).toHaveLength(0);
  expect(compareSheets(dateSheet(100), dateSheet(400)).differences).toHaveLength(1);
  expect(compareSheets(dateSheet(1000), dateSheet(2000)).differences).toHaveLength(1);
});

const REFERENCE_CONTROLLERS = [
  {
    controller: "AAA",
    objects: 663,
    detail: { letter: "A", deviceInstance: 1_500_228, fieldDevices: 116 },
    ede: { states: 261, units: 175, limits: 15 },
  },
  {
    controller: "BAA",
    objects: 820,
    detail: { letter: "B", deviceInstance: 1_501_228, fieldDevices: 165 },
    ede: { states: 214, units: 394, limits: 21 },
  },
  {
    controller: "CAA",
    objects: 407,
    detail: { letter: "C", deviceInstance: 1_502_228, fieldDevices: 74 },
    ede: { states: 96, units: 199, limits: 8 },
  },
] as const;

/** T-38 · Vor und nach der Wiederholung nur die fachlichen Bestandswerte für den Bericht erfassen. */
async function pilotInventory(h: Harness, owner: TestAgent, cabinet: string) {
  const detail = cabinetDetailSchema.parse(
    (await h.call(owner, "get", "/cabinets/" + cabinet).expect(200)).body,
  );
  return {
    cabinet: detail.number,
    buildingGroup: detail.buildingGroup.number,
    room: detail.roomNumber,
    numberStatus: detail.numberStatus,
    iws: detail.iwsCode ? detail.iwsCode.letter + detail.iwsCode.number : null,
    hasB5Reference: detail.hasB5Reference,
    counts: detail.counts,
    controllers: detail.controllers.map(({ letter, deviceInstance, counts }) => ({
      letter,
      deviceInstance,
      ...counts,
    })),
    plants: detail.plants.map(({ code, fromPlantDatabase, numberStatus }) => ({
      code,
      fromPlantDatabase,
      numberStatus,
    })),
  };
}

function verifyInventory(inventory: Awaited<ReturnType<typeof pilotInventory>>) {
  expect(inventory).toMatchObject({
    cabinet: "228 1111 00",
    buildingGroup: 228,
    iws: "B15",
    hasB5Reference: true,
    counts: { fieldDevices: 355, objects: 1890 },
  });
  expect(inventory.controllers, "T-38 · Bestand pro SPS").toEqual(
    REFERENCE_CONTROLLERS.map(({ detail, objects }) => ({ ...detail, objects })),
  );
  expect(inventory.plants.map((p) => p.code)).toEqual(REFERENCE_PLANTS);
  if (process.env.T03_PLANTS) {
    expect(inventory).toMatchObject({ room: "1-125", numberStatus: "confirmed" });
    expect(inventory.plants).toEqual(
      REFERENCE_PLANTS.map((code) => ({
        code,
        fromPlantDatabase: true,
        numberStatus: "confirmed",
      })),
    );
  }
}

async function roundTrip(h: Harness, master: Buffer, original: Buffer) {
  const email = "mte@fzag.example";
  await h.member("owner", email);
  const owner = await h.signIn(email);
  const catalog = await h.upload(owner, "/catalog-imports", master, "T-03");
  const { version } = catalogImportReportSchema.parse(catalog.body);
  if (!version) {
    throw new Error("Mastervorlage ohne Entwurf");
  }
  const published = await h.call(owner, "post", "/catalog-versions/" + version.id + "/publish", {
    version: version.version,
  });
  expect(published.status).toBeLessThan(300);
  // FA-202, T-01 / T-02: Herkunft vor und nach dem B5-Schritt getrennt belegen.
  const plantCodes = async () => {
    const rows = await h.database.admin.query<{ code: number }>(
      "select p.code from plant p join control_cabinet c on c.id=p.control_cabinet_id and c.tenant_id=p.tenant_id join building_group g on g.id=c.building_group_id and g.tenant_id=c.tenant_id where c.tenant_id=$1 and g.number=228 and c.first_plant=1111 and c.suffix=0 order by p.code",
      [h.tenant],
    );
    return rows.rows.map((row) => row.code);
  };
  const plants = process.env.T03_PLANTS;
  if (plants) {
    const path = "/imports/plant-database";
    const file = await readFile(plants);
    const { checksum } = importReportSchema.parse(
      (await h.upload(owner, path + "/preview", file)).body,
    );
    const result = await h.upload(owner, path + "?checksum=" + checksum, file);
    expect(result.status).toBe(200);
  }
  const beforeB5 = await plantCodes();
  const project = await insertId(
    h.database.admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'T-03', current_date, current_date + 365)",
    [h.tenant],
  );
  const path = "/projects/" + project + "/imports/b5";
  const preview = b5ImportReportSchema.parse(
    (await h.upload(owner, path + "/preview", original)).body,
  );
  expect(preview.blockers.length).toBe(0);
  expect(preview.catalogVersion.id).toBe(version.id);
  const imported = b5ImportReportSchema.parse(
    (
      await h.upload(owner, path + "?checksum=" + preview.checksum, original).field(
        "choices",
        // Im isolierten Vergleich die Zielnamen übernehmen, damit T-03 die Unterschiede nachweist.
        JSON.stringify(developmentNameChoices(preview)),
      )
    ).body,
  );
  const result = await h.database.admin.query<{ id: string }>(
    "select control_cabinet_id as id from project_control_cabinet where project_id = $1 and tenant_id=$2",
    [project, h.tenant],
  );
  const cabinet = result.rows[0]?.id;
  if (!cabinet || result.rows.length !== 1) {
    throw new Error("Genau ein Schaltschrank erwartet");
  }
  const afterB5 = await plantCodes();
  const inventory = await pilotInventory(h, owner, cabinet);
  const regular = await exportCabinet(h, owner, cabinet);
  const historical = await exportCabinet(h, owner, cabinet, "b5-reference");
  const ede = await auditEdeExports(h, owner, cabinet);
  const exported = process.env.T03_REFERENCE === "1" ? historical : regular;
  const repeated = b5ImportReportSchema.parse(
    (await h.upload(owner, path + "/preview", original)).body,
  );
  const repeat = await h
    .upload(owner, path + "?checksum=" + repeated.checksum, original)
    .field("choices", JSON.stringify(developmentNameChoices(repeated)));
  const afterRepeat = await plantCodes();
  const structure = {
    inventory,
    inventoryAfterRepeat: await pilotInventory(h, owner, cabinet),
    beforeB5,
    afterB5,
    added: afterB5.filter((code) => !beforeB5.includes(code)),
    afterRepeat,
    repeatStatus: repeat.status,
    repeatNew: repeated.devices.filter((d) => d.status === "new").length,
    repeatOnly: repeated.devices.filter((d) => d.status === "only-infralink").length,
    repeatApplied: b5ImportReportSchema.parse(repeat.body).applied,
  };
  const file = process.env.T03_XLSX;
  if (file) {
    if (!isAbsolute(file) || !file.endsWith(".xlsx")) {
      throw new Error("Absoluter XLSX-Pfad für T03_XLSX erforderlich");
    }
    await writeFile(file, exported, { flag: "wx", mode: 0o600 });
  }
  const pair = comparePair(
    await readXlsxFile(original, { trim: false }),
    await readXlsxFile(historical, { trim: false }),
    await readXlsxFile(regular, { trim: false }),
  );
  const { ref, live } = pair;
  const comparison = process.env.T03_REFERENCE === "1" ? ref : live;
  const b4 = await auditReference(
    original,
    master,
    exported,
    preview.issues,
    comparison.differences,
  );
  const report = {
    structure,
    ede,
    imported: imported.applied,
    previewB4: preview.b4,
    reference: { raw: ref.differences.length, ...ref.proof },
    working: { raw: live.differences.length, counters: live.counters, b2: live.b2 },
    catalogVersion: preview.catalogVersion,
    b4,
    ...comparison,
  };
  return { report, pair };
}

function comparePair(
  original: ReadonlyArray<Sheet>,
  historical: ReadonlyArray<Sheet>,
  regular: ReadonlyArray<Sheet>,
) {
  return {
    original,
    historical,
    regular,
    ref: compareSheets(original, historical),
    live: compareSheets(original, regular),
  };
}

function verifyPair({ original, historical, regular, ref, live }: ReturnType<typeof comparePair>) {
  const notes = historical[0];
  expect(notes?.sheet).toBe("Referenzausgabe");
  expect(regular.some((s) => s.sheet === "Referenzausgabe")).toBe(false);
  expect(ref.counts).toEqual(live.counts);
  const plantCodes = new Set(
    original.flatMap((s) =>
      s.sheet.startsWith("Projekt Controller ")
        ? s.data.flatMap((r) =>
            r[columnIndex("N")] === "Anlageart/Laufnummer:" ? [Number(r[columnIndex("Q")])] : [],
          )
        : [],
    ),
  );
  expect([...plantCodes].toSorted((a, b) => a - b)).toEqual(REFERENCE_PLANTS);
  expect(ref.proof).toEqual({ verifiedRows: 17, unresolved: [], unmatchedEvidence: 0 });
  expect(ref.counts.reduce((sum, row) => sum + row.exported, 0)).toBe(1890);
  expect(ref.counts).toHaveLength(REFERENCE_CONTROLLERS.length);
  for (const { controller, objects } of REFERENCE_CONTROLLERS) {
    expect(ref.counts.find((row) => row.sheet === b5SheetName(controller))).toMatchObject({
      original: objects,
      exported: objects,
    });
  }
  expect(live.b2.exported.invalid).toHaveLength(0);
  for (const audit of live.counters) {
    expect(audit.exported.findings).toHaveLength(0);
  }
  expect(ref.b2.exported.invalid.map(({ line, ...entry }) => entry)).toEqual(
    ref.b2.original.invalid.map(({ line, ...entry }) => entry),
  );
  for (const audit of ref.counters) {
    expect(audit.exported.findings.map(({ row, ...entry }) => entry)).toEqual(
      audit.original.findings.map(({ row, ...entry }) => entry),
    );
  }
  // Keine Ausnahme für Wertdifferenzen. Für Mehrdeutigkeiten beide Seiten einzeln über die Herkunft nachweisen.
  expect(ref.differences.some((d) => d.kind === "value" || d.kind === "sheet")).toBe(false);
  for (const diff of ref.differences) {
    const ga = diff.sheet.split(" ").at(-1);
    const found = notes?.data.some((row) => {
      if (row[0] !== ga || typeof row[1] !== "number") {
        return false;
      }
      if (diff.originalLine !== null) {
        const source = original.find((s) => s.sheet === diff.sheet)?.data[diff.originalLine - 1];
        const stamp = source?.[columnIndex("AU")];
        return (
          row[1] === diff.originalLine &&
          (row[3] ?? "") === (diff.original ?? "") &&
          (row[5] ?? "") === (source?.[columnIndex("AV")] ?? "") &&
          (typeof stamp !== "object" ||
            stamp === null ||
            row[4] === fromSwissWallClock(stamp).toISOString())
        );
      }
      return (
        diff.kind === "added" &&
        (row[6] === diff.exported || (row[2] === "Doppelter Name" && row[3] === diff.exported))
      );
    });
    expect(
      found,
      "Herkunft für " + ga + " Zeile " + String(diff.originalLine ?? diff.exportedLine),
    ).toBe(true);
  }
  for (const item of ref.appendices.apparatus.differences) {
    expect(item.before.length).toBeGreaterThan(1);
    expect(
      notes?.data.some((row) => row[3] === item.key && row[4] === item.before.join(" / ")),
    ).toBe(true);
  }
  expect(ref.appendices.systemParts.differences).toHaveLength(0);
  expect(ref.appendices.notificationClasses.differences).toHaveLength(0);

  expect(ref.differences).toHaveLength(23);
  expect(ref.appendices.apparatus.differences).toHaveLength(1);
  expect(regular.some((s) => s.sheet === "Quellzeilen")).toBe(false);
  for (const audit of ref.counters) {
    expect(audit.exported.totals).toEqual(audit.original.totals);
  }
}

// Zusätzliche Abnahme der beiden Browserdownloads. Die strenge Prüfung unten bleibt unverändert.
if (process.env.T03_UI_REFERENCE) {
  test("T-03, PR-14, FA-553 – Excel-Herkunft und Arbeitsstand der Browserdownloads", async () => {
    const paths = [
      process.env.T03_UI_SOURCE,
      process.env.T03_UI_REFERENCE,
      process.env.T03_UI_REGULAR,
    ];
    const [original, historical, regular] = await Promise.all(
      paths.map(async (path) => {
        if (!path || !isAbsolute(path)) {
          throw new Error(
            "Absolute Pfade für T03_UI_SOURCE, T03_UI_REFERENCE und T03_UI_REGULAR erforderlich",
          );
        }
        return readXlsxFile(await readFile(path), { trim: false });
      }),
    );
    if (!original || !historical || !regular) {
      throw new Error("Drei Dateien erforderlich");
    }
    verifyPair(comparePair(original, historical, regular));
  }, 60_000);
}

if (process.env.T03_MASTER || process.env.T03_INPUT || process.env.T03_REPORT) {
  test("T-03, T-38: Referenzprojekt unverändert importieren und exportieren", async () => {
    const { T03_MASTER: master, T03_INPUT: input, T03_REPORT: output } = process.env;
    if (!master || !input || !output || !isAbsolute(output)) {
      throw new Error("T03_MASTER, T03_INPUT und absoluter T03_REPORT erforderlich");
    }
    const h = await startHarness();
    try {
      const { report, pair } = await roundTrip(h, await readFile(master), await readFile(input));
      await writeFile(output, JSON.stringify(report, null, 2), { flag: "wx", mode: 0o600 });
      verifyInventory(report.structure.inventory);
      expect(
        report.structure.inventoryAfterRepeat,
        "T-38 · Stabile Schrank- und SPS-Bestände nach erneuter Übernahme",
      ).toEqual(report.structure.inventory);
      verifyPair(pair);
      expect.soft(report.structure.repeatStatus, "T-02: erneuter Import").toBeLessThan(300);
      expect
        .soft(report.structure.afterRepeat, "FA-202: stabile Zuordnungen")
        .toEqual(report.structure.afterB5);
      if (process.env.T03_PLANTS) {
        expect(report.structure.beforeB5, "T-01: Anlagen vor B5").toEqual(REFERENCE_PLANTS);
        expect(report.structure.added).toEqual([]);
      }
      expect(report.structure).toMatchObject({
        repeatNew: 0,
        repeatOnly: 0,
        repeatApplied: {
          devices: 0,
          objects: 0,
          structure: 0,
          variants: 0,
          updated: 0,
          skipped: [],
        },
      });
      expect(report.imported?.devices).toBe(355);
      expect(report.imported?.objects).toBe(1890);
      expect(report.imported?.skipped.length).toBe(0);
      expect(report.ede, "T-12: lokale Prüfausgabe aller drei Controller").toEqual(
        REFERENCE_CONTROLLERS.map(({ controller, objects, ede }) => ({
          controller,
          objects,
          ...ede,
        })),
      );
      for (const audit of report.working.counters) {
        expect.soft(audit.exported.findings, audit.sheet + " FA-553").toEqual([]);
        expect.soft(audit.exported.totals, audit.sheet + " Zähler").toEqual(audit.original.totals);
      }
      expect
        .soft(report.categories["unclassified"] ?? [], "T-03: nicht klassifizierte Restdifferenzen")
        .toEqual([]);
      expect
        .soft(report.working.b2.exported.invalid, "PR-14: unpassende B2-Verweise im Export")
        .toEqual([]);
      for (const [name, audit] of Object.entries(report.appendices)) {
        expect.soft(audit.used, "T-03: verwendete Schlüssel " + name).toBeGreaterThan(0);
        // Eindeutige Bezeichnungen und das mehrdeutige Kürzel prüft verifyPair im Herkunftsblatt.
      }
      expect.soft(report.b4?.rangeChanges.length, "T-03: Bereichstreffer B4").toBe(0);
      expect
        .soft(report.b4?.unknown, "T-02: eindeutige Geräte mit unbekannter Kombination")
        .toBe(33);
      expect
        .soft(report.b4?.unknownRows, "T-02: Excel-Zeilen mit unbekannter Kombination")
        .toBe(34);
      expect(report.b4?.affected).toBe(34);
      expect(report.b4?.affectedRows).toBe(35);
      expect.soft(report.b4?.groups.length, "T-02: Kombinationen pro Anlageart-Bereich").toBe(23);
      expect.soft(report.b4?.missingPlant, "T-02: fehlender Anlagecode").toBe(1);
      expect.soft(report.b4?.unmatched, "T-02: Abweichungen vom Importbericht").toBe(0);
      expect
        .soft(report.b4?.reported, "T-02: gemeldete Excel-Zeilen")
        .toBe(report.b4?.affectedRows);
      expect(report.previewB4).toEqual({
        unknownRows: report.b4?.unknownRows,
        unknownDevices: report.b4?.unknown,
        missingPlant: report.b4?.missingPlant,
      });
      expect(report.reference.unresolved, "T-03: unbelegte Abweichungen B–BG").toEqual([]);
    } finally {
      await h.stop();
    }
  }, 600_000);
}
