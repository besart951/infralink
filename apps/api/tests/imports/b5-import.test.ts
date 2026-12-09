import type { B5Controller, B5Device, B5Object } from "@infralink/domain";
import { b5ControllerRows, b5SheetName } from "@infralink/domain";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import { writeWorkbook } from "../../src/exports/workbook.ts";
import { b5ImportReportSchema } from "../../src/imports/imports.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { master } from "../support/reference-master.ts";

/**
 * B5-Import am Referenzprojekt 228 1111 00 (Pflichtenheft 6.2, T-02, ADR 0007): Struktur aus der Datei,
 * Katalogvorlagen, Variante, neuer Apparat mit B4-Antrag, Abweichungen, AU/AV; danach ist alles «gleich».
 */

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
let contractor: TestAgent;
let project = "";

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

function device(
  name: string,
  systemPart: string,
  apparatus: string,
  apparatusText: string,
  position: number,
  objects: ReadonlyArray<B5Object>,
): B5Device {
  return {
    name,
    systemPart,
    apparatus,
    systemPartText: systemPart.startsWith("R") ? "Raum" : "Zuluft",
    apparatusText,
    position,
    textIndividual: systemPart.startsWith("R") ? "1-146" : "",
    responsibility: "P",
    bmk: undefined,
    specification: {},
    changedAt: CHANGED,
    changedBy: "SPAU0027",
    objects,
  };
}

const prefix = "B015_228_2111_BAA";

/** AaaVtlNN mit optionaler Rückmeldung und abweichender Einheit (PR-18). */
const valve = device(`${prefix}_R03Vtl14`, "R03", "Vtl", "Ventil", 14, [
  object({
    objectName: `${prefix}_R03Vtl14_AI01`,
    description: "Raum Ventil 1-146 Rueckmeldung",
    type: "AI",
    address: 1,
    textIndividual: "1-146",
    textFix: "Rueckmeldung",
    hwPoints: { AI: 1 },
    unit: "%",
    responsibility: "U",
  }),
  object({
    objectName: `${prefix}_R03Vtl14_AO01`,
    description: "Raum Ventil 1-146 Stellsignal",
    type: "AO",
    address: 1,
    textIndividual: "1-146",
    textFix: "Stellsignal",
    hwPoints: { AO: 1 },
    unit: "V",
  }),
]);

/** AaaTemNN mit zusätzlichem BI05: Variante als Projektvorlage (FA-409). */
const temperature = device(`${prefix}_ZulTem01`, "Zul", "Tem", "Temperatur", 1, [
  object({
    objectName: `${prefix}_ZulTem01_AI01`,
    description: "Zuluft Temperatur Istwert",
    type: "AI",
    address: 1,
    textFix: "Istwert",
    stateText: "Ausgeloest; Normal",
    notificationClass: 98,
    alarmDefinition: "Alarm = High_Limit = ???",
    hwPoints: { AI: 1 },
    unit: "°C",
  }),
  object({
    objectName: `${prefix}_ZulTem01_BI05`,
    description: "Zuluft Temperatur Frost",
    type: "BI",
    address: 5,
    textFix: "Frost",
    hwPoints: { DI: 1 },
  }),
]);

/** Apparat ohne Vorlage und ohne B4: neue Projektvorlage mit B4-Antrag (FA-411, PR-06). */
const heater = device(`${prefix}_R03Ulh01`, "R03", "Ulh", "Umluftheizung", 1, [
  object({
    objectName: `${prefix}_R03Ulh01_BO01`,
    description: "Raum Umluftheizung 1-146 Freigabe",
    type: "BO",
    address: 1,
    textIndividual: "1-146",
    textFix: "Freigabe",
    hwPoints: { DO: 1, DI: 1 },
  }),
]);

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
  plants: [{ code: 2111, name: "Raumregulierung", devices: [valve, temperature, heater] }],
};

async function file(): Promise<Buffer> {
  return workbook([controller]);
}

async function workbook(controllers: ReadonlyArray<B5Controller>): Promise<Buffer> {
  return writeWorkbook(
    controllers.map((entry) => ({
      name: b5SheetName(entry.gaDevice),
      rows: b5ControllerRows(entry),
      controller: true,
    })),
  );
}

/** Ventil R0x VtlNN im zweiten Schaltschrank 228 1112 00, an Controller A oder seinem MS/TP-Gerät B. */
function secondValve(gaDevice: string, room: string, position: number): B5Device {
  const name = `B015_228_2112_${gaDevice}_${room}Vtl${String(position).padStart(2, "0")}`;
  return device(name, room, "Vtl", "Ventil", position, [
    object({
      objectName: `${name}_AO01`,
      description: "Raum Ventil 1-146 Stellsignal",
      type: "AO",
      address: 1,
      textIndividual: "1-146",
      textFix: "Stellsignal",
      hwPoints: { AO: 1 },
      unit: "V",
    }),
  ]);
}

function secondCabinet(extra: ReadonlyArray<B5Device>): ReadonlyArray<B5Controller> {
  const header = {
    cabinetNumber: "228_1112_00",
    description: "Schaltschrank Busgate Nord",
    location: "B15 1-130",
    ipAddress: "10.14.147.112",
    subnetMask: "255.255.255.0",
    gateway: "10.14.147.254",
    iws: "B015",
    buildingGroup: 228,
    firstPlant: 1112,
  };
  return [
    {
      ...header,
      gaDevice: "AAA",
      deviceName: "B015_228_1112_AAA",
      deviceInstance: 1_500_228,
      plants: [{ code: 2112, name: "Raum Nord", devices: [secondValve("AAA", "R01", 1)] }],
    },
    {
      ...header,
      gaDevice: "ABA",
      deviceName: "B015_228_1112_ABA",
      deviceInstance: 1_500_228,
      plants: [
        {
          code: 2112,
          name: "Raum Nord",
          devices: [secondValve("ABA", "R02", 1), ...extra],
        },
      ],
    },
  ];
}

async function applyAs(agent: TestAgent, body: Buffer) {
  const preview = b5ImportReportSchema.parse(
    (await h.upload(agent, `/projects/${project}/imports/b5/preview`, body)).body,
  );
  return h.upload(agent, `/projects/${project}/imports/b5?checksum=${preview.checksum}`, body);
}

async function publish(label: string) {
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(false), label)).body,
  );
  if (report.version === null) {
    throw new Error("kein Entwurf");
  }
  return catalogVersionSchema.parse(
    (
      await h.call(owner, "post", `/catalog-versions/${report.version.id}/publish`, {
        version: report.version.version,
      })
    ).body,
  );
}

beforeAll(async () => {
  h = await startHarness();
  await h.member("owner", "mte@fzag.example");
  const plannerId = await h.member("planner", "planer@planer.example");
  const contractorId = await h.member("contractor", "monteur@unternehmer.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  contractor = await h.signIn("monteur@unternehmer.example");
  await publish("Master V2.2.3");
  project = await insertId(
    h.database.admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate', '2026-01-01', '2026-12-31')",
    [h.tenant],
  );
  await h.database.admin.query(
    "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit'), ($1, $2, $4, 'edit')",
    [h.tenant, project, plannerId, contractorId],
  );
}, 120_000);

afterAll(async () => {
  await h.stop();
});

describe("B5-Import (6.2, T-02, ADR 0007)", () => {
  test("Vorschau: Struktur fehlt, drei neue Geräte, Variante und neuer Apparat", async () => {
    const response = await h.upload(owner, `/projects/${project}/imports/b5/preview`, await file());
    expect(response.status).toBe(200);
    const report = b5ImportReportSchema.parse(response.body);
    expect(report.cabinet).toBe("228 1111 00");
    expect(report.structure.filter((item) => !item.exists).map((item) => item.kind)).toEqual([
      "building-group",
      "iws-code",
      "cabinet",
      "plant",
      "controller",
      "room",
    ]);
    expect(report.devices.map((entry) => [entry.name, entry.status])).toEqual([
      [`${prefix}_R03Vtl14`, "new"],
      [`${prefix}_ZulTem01`, "new"],
      [`${prefix}_R03Ulh01`, "new"],
    ]);
    expect(report.variants).toEqual([
      expect.objectContaining({ pattern: "AaaTemNN", newApparatus: false, deviceCount: 1 }),
      expect.objectContaining({ pattern: "AaaUlhNN", newApparatus: true, deviceCount: 1 }),
    ]);
    expect(report.issues.some((issue) => issue.message.includes("PR-06"))).toBe(true);
    expect(report.blockers).toEqual([]);
    expect(report.objectCount).toBe(5);
    expect(report.applied).toBeNull();
  });

  test("Planer darf Stammdaten nicht anlegen: Übernahme gesperrt", async () => {
    const report = b5ImportReportSchema.parse(
      (await h.upload(planner, `/projects/${project}/imports/b5/preview`, await file())).body,
    );
    expect(report.blockers).toEqual([expect.stringContaining("Stammdaten")]);
    const blocked = await h.upload(
      planner,
      `/projects/${project}/imports/b5?checksum=${report.checksum}`,
      await file(),
    );
    expect(blocked.body).toMatchObject({ code: "BLOCKED" });
  });

  test("Unternehmer legen keine Feldgeräte an: Import verboten (6.2)", async () => {
    const response = await h.upload(
      contractor,
      `/projects/${project}/imports/b5/preview`,
      await file(),
    );
    expect(response.status).toBe(403);
  });

  test("Übernahme mit Prüfsumme legt Struktur, Varianten, B4-Antrag und Geräte an", async () => {
    const wrong = await h.upload(
      owner,
      `/projects/${project}/imports/b5?checksum=falsch`,
      await file(),
    );
    expect(wrong.body).toMatchObject({ code: "CHECKSUM" });
    const preview = b5ImportReportSchema.parse(
      (await h.upload(owner, `/projects/${project}/imports/b5/preview`, await file())).body,
    );
    const response = await h.upload(
      owner,
      `/projects/${project}/imports/b5?checksum=${preview.checksum}`,
      await file(),
    );
    const report = b5ImportReportSchema.parse(response.body);
    expect(report.applied).toMatchObject({ devices: 3, objects: 5, variants: 2, skipped: [] });

    const admin = h.database.admin;
    const objects = await admin.query<{
      object_name: string;
      unit: string | null;
      changed_by_code: string;
    }>("select object_name, unit, changed_by_code from bacnet_object order by object_name");
    expect(objects.rows.map((row) => row.object_name)).toEqual([
      `${prefix}_R03Ulh01_BO01`,
      `${prefix}_R03Vtl14_AI01`,
      `${prefix}_R03Vtl14_AO01`,
      `${prefix}_ZulTem01_AI01`,
      `${prefix}_ZulTem01_BI05`,
    ]);
    expect(objects.rows.find((row) => row.object_name.endsWith("Vtl14_AO01"))).toMatchObject({
      unit: "V",
      changed_by_code: "SPAU0027",
    });
    const request = await admin.query<{ apparatus: string; system_part: string; status: string }>(
      "select apparatus, system_part, status from b4_request",
    );
    expect(request.rows).toEqual([{ apparatus: "Ulh", system_part: "R01", status: "open" }]);
    const templates = await admin.query<{ pattern: string }>(
      "select pattern from project_template where project_id = $1 order by pattern",
      [project],
    );
    expect(templates.rows.map((row) => row.pattern)).toEqual(["AaaTemNN", "AaaUlhNN"]);
    const cabinet = await admin.query<{ count: string }>(
      "select count(*) from project_control_cabinet where project_id = $1",
      [project],
    );
    expect(cabinet.rows[0]?.count).toBe("1");
    // Ein Live-Ereignis für den ganzen Import, Audit pro Datensatz (AGENTS.md, Massenänderung).
    const events = await admin.query<{ entity: string; operation: string }>(
      "select entity, operation from domain_event where entity in ('b5_import', 'field_device', 'plant', 'sps_controller') order by seq",
    );
    expect(events.rows).toEqual([{ entity: "b5_import", operation: "bulk-update" }]);
    const audit = await admin.query<{ count: string }>(
      "select count(*) from audit_log where entity = 'field_device' and operation = 'create'",
    );
    expect(audit.rows[0]?.count).toBe("3");
  });

  test("dieselbe Datei danach: alles gleich, Varianten wiederverwendet (ADR 0007)", async () => {
    const report = b5ImportReportSchema.parse(
      (await h.upload(owner, `/projects/${project}/imports/b5/preview`, await file())).body,
    );
    expect(report.structure.filter((item) => !item.exists)).toEqual([]);
    expect(
      report.devices.map((entry) => ({
        name: entry.name,
        status: entry.status,
        differences: entry.differences,
      })),
    ).toEqual(
      [valve, temperature, heater].map((entry) => ({
        name: entry.name,
        status: "same",
        differences: [],
      })),
    );
    expect(report.controllers).toEqual([{ gaDevice: "BAA", exists: true, differences: [] }]);
    expect(report.variants.every((variant) => variant.exists)).toBe(true);
  });

  test("Gebäudegruppe vorhanden, Schaltschrank neu, mit MS/TP-Gerät (Review B5-Import)", async () => {
    const response = await applyAs(owner, await workbook(secondCabinet([])));
    expect(response.status).toBe(200);
    const report = b5ImportReportSchema.parse(response.body);
    expect(report.structure.filter((item) => !item.exists).map((item) => item.kind)).toEqual([
      "cabinet",
      "plant",
      "controller",
      "mstp",
      "room",
      "room",
    ]);
    expect(report.applied).toMatchObject({ devices: 2, skipped: [] });
    const devices = await h.database.admin.query<{ name: string; mstp: string | null }>(
      `select o.object_name as name, d.mstp_device_id as mstp from field_device d
         join bacnet_object o on o.field_device_id = d.id where o.object_name like 'B015_228_2112_%' order by 1`,
    );
    expect(devices.rows.map((row) => [row.name, row.mstp !== null])).toEqual([
      ["B015_228_2112_AAA_R01Vtl01_AO01", false],
      ["B015_228_2112_ABA_R02Vtl01_AO01", true],
    ]);
  });

  test("erneuter Import: neues Gerät hängt am vorhandenen MS/TP-Gerät", async () => {
    const body = await workbook(secondCabinet([secondValve("ABA", "R02", 2)]));
    const preview = b5ImportReportSchema.parse(
      (await h.upload(owner, `/projects/${project}/imports/b5/preview`, body)).body,
    );
    expect(preview.structure.filter((item) => !item.exists)).toEqual([]);
    const report = b5ImportReportSchema.parse((await applyAs(owner, body)).body);
    expect(report.applied).toMatchObject({ devices: 1 });
    const mstp = await h.database.admin.query<{ count: string }>(
      `select count(distinct d.mstp_device_id) from field_device d join bacnet_object o on o.field_device_id = d.id
         where o.object_name like 'B015_228_2112_ABA_%'`,
    );
    expect(mstp.rows[0]?.count).toBe("1");
    const all = await h.database.admin.query<{ count: string }>("select count(*) from mstp_device");
    expect(all.rows[0]?.count).toBe("1");
  });

  test("Planer: freigegebener Controller nimmt keine neuen Geräte auf", async () => {
    await h.database.admin.query(
      "update sps_controller set status = 'released-phase-3' where letter = 'A'",
    );
    const report = b5ImportReportSchema.parse(
      (
        await h.upload(
          planner,
          `/projects/${project}/imports/b5/preview`,
          await workbook(secondCabinet([secondValve("ABA", "R02", 3)])),
        )
      ).body,
    );
    expect(report.blockers).toEqual([expect.stringContaining("nicht mehr im Entwurf")]);
    await h.database.admin.query("update sps_controller set status = 'draft' where letter = 'A'");
  });

  test("Planer: IWS-Code nicht mit der Gebäudegruppe verknüpft ist Stammdaten", async () => {
    await h.database.admin.query(
      "insert into iws_code (tenant_id, letter, number) values ($1, 'B', 16)",
      [h.tenant],
    );
    const unlinked = secondCabinet([]).map((entry) => ({
      ...entry,
      iws: "B016",
      cabinetNumber: "228_1113_00",
      firstPlant: 1113,
    }));
    const report = b5ImportReportSchema.parse(
      (await h.upload(planner, `/projects/${project}/imports/b5/preview`, await workbook(unlinked)))
        .body,
    );
    expect(report.blockers).toEqual(
      expect.arrayContaining([expect.stringContaining("Stammdaten")]),
    );
  });
});
