import { strFromU8, unzipSync } from "fflate";
import type TestAgent from "supertest/lib/agent.js";
import readXlsxFile, { readSheet } from "read-excel-file/node";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import { createdDeviceSchema, deviceDetailSchema } from "../../src/devices/field-device.schemas.ts";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import {
  actionResultSchema,
  csvExportSchema,
  reviewStateSchema,
} from "../../src/review/review.schemas.ts";
import { download, exportCabinet, finished } from "../support/export-job.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness, JsonBody } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { master } from "../support/reference-master.ts";
import { auditEde } from "./ede-audit.ts";

/**
 * Exporte am Referenzprojekt 228 1111 00 (Pflichtenheft Kapitel 6, NFA-104, ADR 0005): B5-Excel als
 * Hintergrundauftrag, CSV wie B5, Export einer Revision, Mandanten-JSON und das Kürzel in AV (FA-106).
 */

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
let contractor: TestAgent;
let outsider: TestAgent;
const ids = { controllerB: "", plant2111: "", project: "", device: "", valve32: "", cabinet: "" };

async function publish(label: string, extended: boolean) {
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(extended), label)).body,
  );
  const draft = report.version;
  if (draft === null) {
    throw new Error("kein Entwurf");
  }
  // Zusätzlicher Bereich für den Export eines Altbestands mit auslaufender Kombination (PR-07).
  await h.database.admin.query(
    "insert into b4_combination (tenant_id,catalog_version_id,from_code,to_code,system_part,apparatus,status,origin) values ($1,$2,1111,1399,'R01','Vtl','retiring','master')",
    [h.tenant, draft.id],
  );
  const published = await h.call(owner, "post", `/catalog-versions/${draft.id}/publish`, {
    version: draft.version,
  });
  return catalogVersionSchema.parse(published.body);
}

function body(values: JsonBody): JsonBody {
  return {
    plantId: ids.plant2111,
    systemPart: "R03",
    apparatus: "Vtl",
    templatePattern: "AaaVtlNN",
    ...values,
  };
}

beforeAll(async () => {
  h = await startHarness();
  await h.member("owner", "mte@fzag.example");
  const plannerId = await h.member("planner", "planer@planer.example");
  const contractorId = await h.member("contractor", "unternehmer@bau.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  contractor = await h.signIn("unternehmer@bau.example");
  await h.member("planner", "fremd@andere.example");
  outsider = await h.signIn("fremd@andere.example");
  await publish("Master V2.2.3", false);

  const admin = h.database.admin;
  const tenant = h.tenant;
  const iws = await insertId(
    admin,
    "insert into iws_code (tenant_id, letter, number) values ($1, 'B', 15)",
    [tenant],
  );
  const group = await insertId(
    admin,
    "insert into building_group (tenant_id, number, name) values ($1, 228, 'Busgate Süd')",
    [tenant],
  );
  await admin.query(
    "insert into building_group_iws_code (tenant_id, building_group_id, iws_code_id) values ($1, $2, $3)",
    [tenant, group, iws],
  );
  ids.cabinet = await insertId(
    admin,
    "insert into control_cabinet (tenant_id, building_group_id, first_plant, name, iws_code_id) values ($1, $2, 1111, 'Klimazentrale', $3)",
    [tenant, group, iws],
  );
  ids.plant2111 = await insertId(
    admin,
    "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 2111, 'Raumautomation')",
    [tenant, group, ids.cabinet],
  );
  ids.controllerB = await insertId(
    admin,
    "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'B', 1501228)",
    [tenant, ids.cabinet],
  );
  await admin.query(
    "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
    [tenant, ids.controllerB, ids.plant2111, ids.cabinet],
  );
  for (const [index, roomNumber] of [
    [1, "1-125"],
    [2, "1-130"],
    [3, "1-146"],
  ] as const) {
    await admin.query(
      "insert into room (tenant_id, plant_id, kind, index, room_number, name) values ($1, $2, 'R', $3, $4, 'Raum')",
      [tenant, ids.plant2111, index, roomNumber],
    );
  }
  ids.project = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate', '2026-01-01', '2026-12-31')",
    [tenant],
  );
  await admin.query(
    "insert into project_control_cabinet (tenant_id, project_id, control_cabinet_id) values ($1, $2, $3)",
    [tenant, ids.project, ids.cabinet],
  );
  for (const user of [plannerId, contractorId]) {
    await admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit')",
      [tenant, ids.project, user],
    );
  }
}, 180_000);

afterAll(async () => {
  await h.stop();
});

type Job = z.infer<typeof exportJobSchema>;

const tenantExport = z.object({
  bacnetObjects: z.array(z.object({ objectName: z.string() })),
  catalogVersions: z.array(z.object({ content: z.object({ templates: z.array(z.unknown()) }) })),
});

async function requestJob(agent: TestAgent, path: string, payload?: JsonBody): Promise<Job> {
  const response = await h.call(agent, "post", path, payload);
  expect(response.status).toBe(201);
  return exportJobSchema.parse(response.body);
}

/** Zelle eines Blatts als Text (Zeile und Spalte wie in Excel). */
function cellAt(
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  line: number,
  letters: string,
): string {
  let index = 0;
  for (const letter of letters) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  const value = rows[line - 1]?.[index - 1];
  return value === null || value === undefined ? "" : String(value);
}

let valve = "";

describe("Exporte (Pflichtenheft Kapitel 6)", () => {
  test("B5-Export eines Schaltschranks als Hintergrundauftrag (Pflichtenheft 6.4, NFA-104, FA-106)", async () => {
    // Kürzel am eigenen Konto (FA-106); ohne Kürzel gilt der Teil der E-Mail vor dem @.
    const before = await h.call(planner, "get", "/me/account");
    expect(before.body).toMatchObject({ code: null, effectiveCode: "planer" });
    const account = await h.call(planner, "patch", "/me/account", { code: "SPAU0027" });
    expect(account.body).toMatchObject({ code: "SPAU0027", effectiveCode: "SPAU0027" });
    expect((await h.call(planner, "patch", "/me/account", { code: "a b" })).status).toBe(400);
    const created = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "R03", position: 14 }),
    );
    expect(created.status).toBe(201);
    valve = createdDeviceSchema.parse(created.body).id;
    const started = Date.now();
    const job = await finished(
      h,
      planner,
      await requestJob(planner, `/cabinets/${ids.cabinet}/exports`, { kind: "b5-xlsx" }),
    );
    expect(job).toMatchObject({ status: "done", progress: 100 });
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(job.fileName).toMatch(/^E_228_1111_42_GA-Objektliste_\d{4}_\d{2}_\d{2}\.xlsx$/);
    const file = await download(h, planner, job);
    expect(file.type).toContain("spreadsheetml");
    expect(file.disposition).toContain("E_228_1111_42_GA-Objektliste_");
    // T-30 · Auch ein unabhängiger Leser findet den integrierten Excel-Stil.
    const styles = strFromU8(unzipSync(file.content)["xl/styles.xml"] ?? new Uint8Array());
    expect(styles).toContain('name="Normal"');
    expect(styles).toContain('builtinId="0"');
    const sheets = (await readXlsxFile(file.content)).map((sheet) => sheet.sheet);
    expect(sheets).toEqual([
      "Projekt Controller BAA",
      "Definition AT Funktionen",
      "Beilage B2 | Zustandtexte",
      "Beilage B3 | Meldeklassen",
      "Beilage B4 | Bezeichnung",
    ]);
    const rows = await readSheet(file.content, "Projekt Controller BAA");
    expect(cellAt(rows, 2, "C")).toBe("BAA");
    expect(cellAt(rows, 3, "C")).toBe("228_1111_00");
    expect(cellAt(rows, 5, "C")).toBe("1501228");
    expect(cellAt(rows, 17, "Q")).toBe("1111");
    // Anlage 2111 ist nicht die aus dem Kopf und erhält einen eigenen Block.
    const names = rows.map((row) => String(row[1] ?? ""));
    const device = names.indexOf("B015_228_2111_BAA_R03Vtl14") + 1;
    expect(device).toBeGreaterThan(19);
    expect(cellAt(rows, device - 1, "Q")).toBe("2111");
    expect(cellAt(rows, device, "C")).toBe("Raum Ventil  - R03 | Vtl");
    expect(cellAt(rows, device + 1, "B")).toBe("B015_228_2111_BAA_R03Vtl14_AO01");
    expect(cellAt(rows, device + 1, "M")).toBe("true");
    expect(cellAt(rows, device + 1, "X")).toBe("1");
    expect(cellAt(rows, device + 1, "AV")).toBe("SPAU0027");
    expect(cellAt(rows, 14, "X")).toBe("1");
  });

  test("6.6 / T-12 – vier CSV im EDE-Prüfpaket, Rechte und unveränderte Nummern (PR-12)", async () => {
    const path = "/controllers/" + ids.controllerB + "/exports";
    const body = { kind: "controller-ede" };
    const request = async () => finished(h, planner, await requestJob(planner, path, body));
    expect((await h.call(outsider, "post", path, body)).status).toBe(404);
    expect(
      (await h.call(planner, "post", "/cabinets/" + ids.cabinet + "/exports", body)).status,
    ).toBe(400);
    expect(
      (await h.call(planner, "post", "/revisions/" + ids.controllerB + "/exports", body)).status,
    ).toBe(400);
    const admin = h.database.admin;
    const update = async (instance: number | null, unit: string) =>
      admin.query(
        "update bacnet_object set instance_number=$1,unit=$2 where field_device_id=$3 and type='AO'",
        [instance, unit, valve],
      );
    try {
      await update(0, "%");
      const job = await request();
      expect(job).toMatchObject({ kind: "controller-ede", status: "done", error: null });
      expect(job.fileName).toMatch(/^EDE_Pruefausgabe_BAA_\d{4}_\d{2}_\d{2}_0_Vorschlaege\.zip$/);
      expect((await h.call(contractor, "get", "/export-jobs/" + job.id + "/file")).status).toBe(
        404,
      );
      const file = await download(h, planner, job);
      expect(file.type).toBe("application/zip");
      expect(auditEde(file.content, "BAA")).toEqual({
        controller: "BAA",
        objects: 1,
        states: 0,
        units: 1,
        limits: 0,
      });
      const files = unzipSync(file.content);
      expect(Object.keys(files).sort()).toEqual([
        "BAA_EDE.csv",
        "BAA_ObjTypes.csv",
        "BAA_StateTexts.csv",
        "BAA_Units.csv",
      ]);
      expect(new TextDecoder("utf-8", { fatal: true }).decode(files["BAA_EDE.csv"])).toContain(
        ";1501228;B015_228_2111_BAA_R03Vtl14_AO01;1;0;Raum Ventil Stellsignal",
      );
      expect(new TextDecoder().decode(files["BAA_Units.csv"])).toContain("98;percent\r\n");
      await update(null, "unbekannt");
      const failed = await request();
      expect(failed).toMatchObject({
        status: "failed",
        fileName: null,
        error: expect.stringContaining("BACnet-Einheit"),
      });
      expect((await h.call(planner, "get", "/export-jobs/" + failed.id + "/file")).status).toBe(
        409,
      );
    } finally {
      await update(null, "%");
    }
    const proposed = await request();
    expect(proposed.fileName).toContain("_1_Vorschlaege.zip");
    expect(
      (
        await admin.query(
          "select instance_number from bacnet_object where field_device_id=$1 and type='AO'",
          [valve],
        )
      ).rows,
    ).toEqual([{ instance_number: null }]);
  });

  test("FA-505/506: Objekttext und Alarm einzeln speichern, in B5 prüfen und zurücksetzen", async () => {
    const created = await h.call(
      planner,
      "post",
      "/controllers/" + ids.controllerB + "/field-devices",
      body({ position: 16 }),
    );
    const path = "/field-devices/" + createdDeviceSchema.parse(created.body).id;
    const load = async () => deviceDetailSchema.parse((await h.call(planner, "get", path)).body);
    const write = async (options: Array<string>, values: JsonBody) => {
      const { device } = await load();
      const saved = await h.call(planner, "put", path, {
        version: device.version,
        position: device.position,
        textIndividual: device.textIndividual,
        roomNumber: device.roomNumber,
        bmk: device.bmk,
        responsibility: device.responsibility,
        enabledOptionals: options,
        placeholderValues: device.placeholderValues,
        specification: device.specification,
        objectValues: { AO01: values },
        customObjects: [],
      });
      expect(saved.status).toBe(200);
      return load();
    };
    const name = (await load()).device.name;
    const b5 = async () => {
      const job = await finished(
        h,
        planner,
        await requestJob(planner, "/cabinets/" + ids.cabinet + "/exports", { kind: "b5-xlsx" }),
      );
      const file = await download(h, planner, job);
      const rows = await readSheet(file.content, "Projekt Controller BAA");
      return ["AO01", "AI01"].map((address) => {
        const line = rows.findIndex((row) => row[1] === name + "_" + address) + 1;
        expect(line).toBeGreaterThan(0);
        return ["C", "R", "AN"].map((column) => cellAt(rows, line, column));
      });
    };
    await write(["AI01"], {});
    const before = await b5();
    const after = await write(["AI01"], { textIndividual: "Nord", alarmDefinition: "Limit 42" });
    expect(after.objects.find((entry) => entry.type === "AO")).toMatchObject({
      textIndividual: "Nord",
      alarmDefinition: "Limit 42",
      description: "Raum Ventil Nord Stellsignal",
    });
    expect(await b5()).toEqual([["Raum Ventil Nord Stellsignal", "Nord", "Limit 42"], before[1]]);
    const restored = await write(["AI01"], { textIndividual: null });
    expect(restored.objects.find((entry) => entry.type === "AO")?.overrides).toEqual([]);
    expect(await b5()).toEqual(before);
    const removed = await h.call(planner, "delete", path + "?version=" + restored.device.version);
    expect(removed.status).toBe(204);
  });

  test("FA-506/510/511: BMK nur an HW, GMS und Bemerkung je Objekt bis B5", async () => {
    const added = await h.call(
      owner,
      "post",
      "/controllers/" + ids.controllerB + "/field-devices",
      body({ position: 17, enabledOptionals: ["AI01"] }),
    );
    const path = "/field-devices/" + createdDeviceSchema.parse(added.body).id;
    const load = async () => deviceDetailSchema.parse((await h.call(owner, "get", path)).body);
    const save = async (
      values: JsonBody,
      software: JsonBody,
      other: JsonBody = {},
      agent = owner,
    ) => {
      const { device } = await load();
      return h.call(agent, "put", path, {
        version: device.version,
        position: device.position,
        textIndividual: device.textIndividual,
        roomNumber: device.roomNumber,
        bmk: device.bmk,
        responsibility: device.responsibility,
        enabledOptionals: device.enabledOptionals,
        placeholderValues: device.placeholderValues,
        specification: device.specification,
        objectValues: { AO01: values, AI01: other },
        customObjects: [{ type: "BV", address: 5, textFix: "Sperre", ...software }],
      });
    };
    const missingBmk = async () =>
      (await load()).findings.some((f) => f.rule === "PR-17" && f.target.field === "bmk");
    expect((await save({}, {})).status).toBe(200);
    const original = await load();
    expect((await save({}, { bmk: "Falsch" })).status).toBe(422);
    expect((await save({ remark: "Nicht erlaubt" }, {}, {}, planner)).status).toBe(403);
    const hw = { bmk: "1020Y2", remark: "Ventil Nord", gmsVisible: false };
    expect((await save(hw, {})).status).toBe(200);
    expect(await missingBmk()).toBe(true);
    expect((await save({ ...hw, hwPoints: {} }, {})).status).toBe(422);
    const beforeBulk = await load();
    const invalidBulk = await h.call(
      owner,
      "post",
      "/controllers/" + ids.controllerB + "/objects/bulk",
      {
        ids: beforeBulk.objects.map((row) => row.id),
        versions: beforeBulk.objects.map((row) => row.version),
        field: "bmk",
        value: "Y4",
      },
    );
    expect(invalidBulk.status).toBe(422);
    const tooLong = await save(
      { ...hw, textIndividual: "A".repeat(120), textFix: "B".repeat(120) },
      {},
    );
    expect(tooLong.body).toMatchObject({
      code: "PR-03",
      findings: [{ target: { objectName: original.device.name + "_AO01", field: "description" } }],
    });
    const changed = await load();
    expect(changed.objects.find((row) => row.type === "AO")).toMatchObject(hw);
    expect(changed.templateValues["AO01"]?.["gmsVisible"]).toBe(true);
    for (const type of ["AI", "BV"]) {
      const sibling = original.objects.find((row) => row.type === type);
      expect(sibling).toBeDefined();
      const reloaded = changed.objects.find((row) => row.type === type);
      expect(reloaded).toMatchObject({
        bmk: sibling?.bmk,
        remark: sibling?.remark,
        gmsVisible: sibling?.gmsVisible,
      });
    }
    expect(
      (await save(hw, { remark: "Betrieb", gmsVisible: false }, { bmk: "1020Y3" })).status,
    ).toBe(200);
    expect(await missingBmk()).toBe(false);
    const job = await finished(
      h,
      owner,
      await requestJob(owner, "/cabinets/" + ids.cabinet + "/exports", { kind: "b5-xlsx" }),
    );
    const rows = await readSheet((await download(h, owner, job)).content, "Projekt Controller BAA");
    const cells = (code: string) => {
      const line = rows.findIndex((row) => row[1] === changed.device.name + "_" + code) + 1;
      expect(line).toBeGreaterThan(0);
      return ["F", "G", "AT"].map((column) => cellAt(rows, line, column));
    };
    expect(cells("AO01")).toEqual(["1020Y2", "Nein", "% Ventil Nord"]);
    expect(cells("AI01")).toEqual(["1020Y3", "", "%"]);
    expect(cells("BV05")).toEqual(["", "Nein", "Betrieb"]);
    expect((await save({ gmsVisible: true }, {})).status).toBe(200);
    const reset = await load();
    expect(reset.objects.find((row) => row.type === "AO")).toMatchObject({
      gmsVisible: true,
      bmk: null,
      remark: null,
      overrides: [],
    });
    expect((await h.call(owner, "delete", path + "?version=" + reset.device.version)).status).toBe(
      204,
    );
  });

  test("T-03: Spalte M bleibt bei PR-07 wahr und wird im fremden Bereich falsch (PR-06)", async () => {
    // Dieselbe Gerätekombination in zwei anderen Anlageart-Bereichen exportieren.
    const admin = h.database.admin;
    const changePlant = (code: number) =>
      admin.query("update plant set code = $1 where id = $2", [code, ids.plant2111]);
    try {
      for (const [code, expected] of [
        [1112, "true"],
        [4211, "false"],
      ] as const) {
        await changePlant(code);
        const file = await exportCabinet(h, planner, ids.cabinet);
        const rows = await readSheet(file, "Projekt Controller BAA");
        const line = rows.findIndex((row) => row[1] === "B015_228_2111_BAA_R03Vtl14_AO01") + 1;
        expect(line).toBeGreaterThan(19);
        expect(cellAt(rows, line, "M")).toBe(expected);
      }
    } finally {
      await changePlant(2111);
    }
  });

  test("nur der Ersteller sieht Auftrag und Datei; ohne Zugriff kein Export", async () => {
    const job = await requestJob(planner, `/controllers/${ids.controllerB}/exports`, {
      kind: "controller-csv",
    });
    expect((await h.call(contractor, "get", `/export-jobs/${job.id}`)).status).toBe(404);
    expect((await h.call(contractor, "get", `/export-jobs/${job.id}/file`)).status).toBe(404);
    expect(
      (await h.call(outsider, "post", `/cabinets/${ids.cabinet}/exports`, { kind: "b5-xlsx" }))
        .status,
    ).toBe(404);
    expect((await h.call(planner, "post", "/tenant/exports")).status).toBe(403);
    const done = await finished(h, planner, job);
    const file = await download(h, planner, done);
    const text = file.content.toString("utf8");
    expect(text.startsWith("\uFEFFGA-Gerät;BACnet Object Name;Description")).toBe(true);
    expect(text).toContain("BAA;B015_228_2111_BAA_R03Vtl14_AO01;");
    expect(done.fileName).toMatch(/^B015_228_1111_BAA_\d{4}_\d{2}_\d{2}\.csv$/);
    const list = (await h.call(planner, "get", "/export-jobs")).body;
    expect(Array.isArray(list) && list.length >= 2).toBe(true);
  });

  test("Sammeländerung stempelt nur geänderte Objekte; langes E-Mail-Kürzel passt in AV (FA-106, FA-514)", async () => {
    const longEmail = "sehr.langer.name.einer.person.mit.teilen@bau.example";
    const longId = await h.member("planner", longEmail);
    await h.database.admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit')",
      [h.tenant, ids.project, longId],
    );
    const longAgent = await h.signIn(longEmail);
    const second = createdDeviceSchema.parse(
      (
        await h.call(
          planner,
          "post",
          `/controllers/${ids.controllerB}/field-devices`,
          body({ systemPart: "R03", position: 15 }),
        )
      ).body,
    ).id;
    const objects = await h.database.admin.query<{
      id: string;
      field_device_id: string;
      version: number;
    }>(
      "select id, field_device_id,version from bacnet_object where field_device_id = any($1::uuid[])",
      [[valve, second]],
    );
    const valveObjects = objects.rows.filter((row) => row.field_device_id === valve);
    const first = await h.call(planner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: valveObjects.map((row) => row.id),
      versions: valveObjects.map((row) => row.version),
      field: "unit",
      value: "K",
    });
    expect(first.status).toBe(200);
    const all = await h.call(longAgent, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: objects.rows.map((row) => row.id),
      versions: objects.rows.map((row) =>
        row.field_device_id === valve ? row.version + 1 : row.version,
      ),
      field: "unit",
      value: "K",
    });
    expect(all.status).toBe(200);
    const stamps = await h.database.admin.query<{
      field_device_id: string;
      changed_by_code: string;
    }>(
      "select field_device_id, changed_by_code from bacnet_object where field_device_id = any($1::uuid[])",
      [[valve, second]],
    );
    for (const row of stamps.rows) {
      expect(row.changed_by_code).toBe(
        row.field_device_id === valve ? "SPAU0027" : "sehr.langer.name.einer.person.mi",
      );
    }
  });

  test("Revisionen ohne B5-Stand: kein B5-Export, Hinweis statt Fehler (ADR 0005)", async () => {
    const old = await insertId(
      h.database.admin,
      "insert into controller_revision (tenant_id, controller_id, number, name, status, snapshot) values ($1, $2, 99, 'M9-Stand', 'released-phase-3', '{\"objects\": []}') ",
      [h.tenant, ids.controllerB],
    );
    const response = await h.call(owner, "post", `/revisions/${old}/exports`, { kind: "b5-xlsx" });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: "REVISION_TOO_OLD" });
    const list = await h.call(owner, "get", `/controllers/${ids.controllerB}/revisions`);
    expect(JSON.stringify(list.body)).toContain('"b5Exportable":false');
    await h.database.admin.query("delete from controller_revision where id = $1", [old]);
  });

  test("Export einer Revision ist reproduzierbar (Kapitel 6, FA-703)", async () => {
    const view = reviewStateSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/review`)).body,
    );
    await h.database.admin.query(
      "update sps_controller set description = 'Klimazentrale', location = '1-125', ip_address = '010.001.002.003', subnet_mask = '255.255.255.0', gateway = '10.1.2.1' where id = $1",
      [ids.controllerB],
    );
    await h.database.admin.query("update field_device set room_number = '1-146' where id = $1", [
      valve,
    ]);
    const submitted = await h.call(planner, "post", `/controllers/${ids.controllerB}/actions`, {
      action: "submit-phase-3",
      version: view.controller.version,
    });
    expect(submitted.status).toBe(200);
    const released = actionResultSchema.parse(
      (
        await h.call(owner, "post", `/controllers/${ids.controllerB}/actions`, {
          action: "release-phase-3",
          version: actionResultSchema.parse(submitted.body).version,
        })
      ).body,
    );
    const revision = released.revision?.id ?? "";
    const revisions = await h.call(owner, "get", `/controllers/${ids.controllerB}/revisions`);
    expect(JSON.stringify(revisions.body)).toContain('"b5Exportable":true');
    const first = await download(
      h,
      owner,
      await finished(
        h,
        owner,
        await requestJob(owner, `/revisions/${revision}/exports`, { kind: "b5-xlsx" }),
      ),
    );
    const second = await download(
      h,
      owner,
      await finished(
        h,
        owner,
        await requestJob(owner, `/revisions/${revision}/exports`, { kind: "b5-xlsx" }),
      ),
    );
    expect(Buffer.compare(first.content, second.content)).toBe(0);
    const rows = await readSheet(first.content, "Projekt Controller BAA");
    // IP-Adressen ohne führende Nullen (Pflichtenheft 6.4).
    expect(cellAt(rows, 8, "C")).toBe("10.1.2.3");
    const csv = await h.call(owner, "get", `/revisions/${revision}/export.csv`);
    expect(csvExportSchema.parse(csv.body).content).toContain("B015_228_2111_BAA_R03Vtl14_AO01");
  });

  test("vollständiger Mandanten-Export als JSON nur für Mandanten-Admins (Pflichtenheft 7.5)", async () => {
    await h.database.admin.query(
      "update tenant_member set is_admin = true where user_id = (select id from auth_user where email = 'mte@fzag.example')",
    );
    // FA-801 · Original und Planungsstand sind im Admin-Export wiederherstellbar.
    const original = Buffer.from("%PDF-1.7 Anonymisierte Testdatei");
    const drawing = {
      pages: [{ capacity: 40, note: "Zentrale" }],
      positions: [],
      rooms: [],
      zones: [],
    };
    await h.database.admin.query(
      "insert into project_schematic(tenant_id,project_id,file_name,original,drawing) values($1,$2,$3,$4,$5)",
      [h.tenant, ids.project, "Plan.pdf", original, drawing],
    );
    const job = await finished(h, owner, await requestJob(owner, "/tenant/exports"));
    expect(job.status).toBe("done");
    const file = await download(h, owner, job);
    const data: unknown = JSON.parse(file.content.toString("utf8"));
    expect(data).toMatchObject({
      schemaVersion: 1,
      projectSchematics: [
        {
          projectId: ids.project,
          fileName: "Plan.pdf",
          originalBase64: original.toString("base64"),
          drawing,
          links: [],
          version: 1,
        },
      ],
    });
    const document = tenantExport.parse(data);
    expect(document.bacnetObjects.map((entry) => entry.objectName)).toContain(
      "B015_228_2111_BAA_R03Vtl14_AO01",
    );
    expect(document.catalogVersions.length).toBeGreaterThan(0);
  });
});
