import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { b5SheetName, columnIndex } from "@infralink/domain";
import type TestAgent from "supertest/lib/agent.js";
import { expect, test } from "vite-plus/test";
import { catalogImportReportSchema } from "../../src/catalog/catalog.schemas.ts";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import { writeWorkbook } from "../../src/exports/workbook.ts";
import { developmentNameChoices } from "../../src/imports/development-b5-choices.ts";
import { b5ImportReportSchema } from "../../src/imports/imports.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import { download, finished } from "../support/export-job.ts";
import type { Harness } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { compareSheets, compareWorkbooks } from "./b5-comparison.ts";

const sheet = b5SheetName("AAA");
const device = "B015_228_2111_AAA_R03Vtl14";
const point = device + "_AO01";

function example(...rows: Array<Array<string>>) {
  return [{ sheet, data: [...Array.from({ length: 18 }, () => [""]), ...rows] }];
}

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
  expect(report.differences.map((d) => d.kind)).toEqual(["duplicate", "value", "missing", "added"]);
  expect(
    compareSheets(example(["", point]), [
      { sheet: b5SheetName("BAA"), data: example(["", point])[0]?.data ?? [] },
    ]).differences.map((d) => d.kind),
  ).toEqual(["sheet", "missing", "sheet", "added"]);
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

async function exportCabinet(h: Harness, owner: TestAgent, cabinet: string) {
  const requested = await h.call(owner, "post", "/cabinets/" + cabinet + "/exports", {
    kind: "b5-xlsx",
  });
  expect(requested.status).toBe(201);
  const job = await finished(h, owner, exportJobSchema.parse(requested.body), 1200);
  expect(job.status).toBe("done");
  return (await download(h, owner, job)).content;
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
  const plants = process.env.T03_PLANTS;
  if (plants) {
    const result = await h.upload(owner, "/imports/plant-database", await readFile(plants));
    expect(result.status).toBe(200);
  }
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
    "select control_cabinet_id as id from project_control_cabinet where project_id = $1",
    [project],
  );
  const cabinet = result.rows[0]?.id;
  if (!cabinet || result.rows.length !== 1) {
    throw new Error("Genau ein Schaltschrank erwartet");
  }
  const exported = await exportCabinet(h, owner, cabinet);
  return { imported: imported.applied, ...(await compareWorkbooks(original, exported)) };
}

if (process.env.T03_MASTER || process.env.T03_INPUT || process.env.T03_REPORT) {
  test("T-03: Referenzprojekt unverändert importieren und exportieren", async () => {
    const { T03_MASTER: master, T03_INPUT: input, T03_REPORT: output } = process.env;
    if (!master || !input || !output || !isAbsolute(output)) {
      throw new Error("T03_MASTER, T03_INPUT und absoluter T03_REPORT erforderlich");
    }
    const h = await startHarness();
    try {
      const report = await roundTrip(h, await readFile(master), await readFile(input));
      await writeFile(output, JSON.stringify(report, null, 2), { flag: "wx", mode: 0o600 });
      expect(report.imported?.objects).toBe(1890);
      expect(report.imported?.skipped.length).toBe(0);
      expect(report.counts).toHaveLength(3);
      for (const [controller, count] of [
        ["AAA", 663],
        ["BAA", 820],
        ["CAA", 407],
      ] as const) {
        expect(report.counts.find((row) => row.sheet === b5SheetName(controller))).toMatchObject({
          original: count,
          exported: count,
        });
      }
      expect(report.differences.length, "T-03: Abweichungen im lokalen Bericht").toBe(0);
    } finally {
      await h.stop();
    }
  }, 600_000);
}
