import { FZAG_NAMING_SCHEME } from "@infralink/domain";
import { waitForConcurrentWrite } from "../support/concurrent-write.ts";
import type { B5Controller, B5Device, B5Object } from "@infralink/domain";
import { b5ControllerRows, b5SheetName, columnIndex } from "@infralink/domain";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import { inTenantTransaction } from "../../src/db/tenant-transactions.ts";
import { ExportDataRepository } from "../../src/exports/export-data.repository.ts";
import {
  buildingGroupSummarySchema,
  cabinetDetailSchema,
  iwsCodeSchema,
  plantSchema,
} from "../../src/structure/structure.schemas.ts";
import { CabinetRepository } from "../../src/structure/cabinet.repository.ts";
import { writeWorkbook } from "../../src/exports/workbook.ts";
import { readSheetsStartingWith } from "../../src/imports/workbook.ts";
import { b5ImportReportSchema } from "../../src/imports/imports.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness } from "../support/harness.ts";
import { exportCabinet } from "../support/export-job.ts";
import { compareWorkbooks } from "./b5-comparison.ts";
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
let plannerUser = "";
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
    size: "KVS 50",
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
  return optionalHeader(["VLAN-ID:", "00042"]);
}

async function optionalHeader(cells: ReadonlyArray<string>, entry = controller): Promise<Buffer> {
  const rows = b5ControllerRows(entry).map((row) => [...row]);
  rows[10] = [null, ...cells];
  return writeWorkbook([{ name: b5SheetName(entry.gaDevice), rows, controller: true }]);
}

async function currentVlan() {
  const result = await h.database.admin.query<{ vlan: string | null }>(
    "select vlan from sps_controller where letter='B'",
  );
  return result.rows[0]?.vlan;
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
function secondValve(gaDevice: string, room: string, position: number, plant = 2112): B5Device {
  const name = `B015_228_${plant}_${gaDevice}_${room}Vtl${String(position).padStart(2, "0")}`;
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

async function applyAs(agent: TestAgent, body: Buffer, confirmedRooms?: Record<string, string>) {
  const preview = b5ImportReportSchema.parse(
    (await h.upload(agent, `/projects/${project}/imports/b5/preview`, body)).body,
  );
  return h
    .upload(agent, `/projects/${project}/imports/b5?checksum=${preview.checksum}`, body)
    .field(
      "choices",
      JSON.stringify({
        default: "infralink",
        fields: {},
        versions: versionsOf(preview),
        confirmedRooms,
      }),
    );
}

async function publish(label: string) {
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(false), label)).body,
  );
  if (report.version === null) {
    throw new Error("kein Entwurf");
  }
  // Eine zweite gültige Nummer für dieselbe geordnete Liste (T-03).
  await h.database.admin.query(
    "insert into state_text (tenant_id, catalog_version_id, reference, text) values ($1,$2,1099,'Aus; Ein')",
    [h.tenant, report.version.id],
  );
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
  plannerUser = plannerId;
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

  test("FA-205, PR-02 #243 · Identität aus C2 bis C4, IWS, Gruppe und erster Anlage für alle Blätter prüfen", async () => {
    for (const [change, field] of [
      [{ deviceName: "B015_228_1111_AAA" }, "C4"],
      [{ deviceName: "B015_228_1110_BAA", cabinetNumber: "228_1110_00", firstPlant: 1110 }, "C3"],
      [{ deviceName: "B015_228_6500_BAA", cabinetNumber: "228_6500_00", firstPlant: 6500 }, "C3"],
      [{ buildingGroup: 229 }, "Gebäudegruppe"],
      [{ firstPlant: 1112 }, "erste Anlage"],
      [{ iws: "B016" }, "C4"],
    ] as const) {
      const body = await workbook([{ ...controller, ...change }]);
      expect((await previewOf(body)).blockers).toContainEqual(expect.stringContaining(field));
      expect((await applyAs(owner, body)).body).toMatchObject({ code: "BLOCKED" });
    }
    const incomplete = await previewOf(
      await workbook([{ ...controller, iws: "B15", deviceName: "" }]),
    );
    expect(incomplete.blockers).toEqual([]);
    expect(incomplete.issues).toContainEqual(
      expect.objectContaining({
        row: 4,
        severity: "warning",
        message: expect.stringContaining("B015_228_1111_BAA"),
      }),
    );
  });

  test("PR-17 #243 · Leeres C6, C7 und fehlende Netzwerkfelder der SPS vor der Übernahme anzeigen", async () => {
    const source = {
      ...controller,
      description: " ",
      location: "",
      ipAddress: "",
      subnetMask: "",
      gateway: "",
    };
    const report = await previewOf(await workbook([source]));
    expect(report.blockers).toEqual([]);
    expect(
      report.issues.filter((issue) => issue.message.includes("PR-17")).map((issue) => issue.row),
    ).toEqual([6, 7, 8, 9, 10]);
  });

  test("PR-08 #243 · Anlagen mit Null oder ausserhalb des veröffentlichten Bereichs nicht neu erzeugen", async () => {
    for (const code of [2190, 9999]) {
      const input = await workbook([
        {
          ...controller,
          plants: [
            { code, name: "Fehlerhafter Block", devices: [secondValve("BAA", "R03", 4, code)] },
          ],
        },
      ]);
      const result = await previewOf(input);
      expect(result.blockers).toContainEqual(expect.stringContaining(`228 ${code}`));
      expect((await applyAs(owner, input)).body).toMatchObject({ code: "BLOCKED" });
    }
  });

  test("FA-209 #243 · MS/TP-Kennung samt Gerätetyp prüfen und abweichendes C7 offenlegen", async () => {
    const [sps, bus] = secondCabinet([]);
    if (!sps || !bus) {
      throw Error("Blätter fehlen");
    }
    for (const [change, field] of [
      [{ deviceName: "B015_228_1112_ABB" }, "C4"],
      [{ deviceName: "B016_228_1112_ABA", iws: "B016" }, "IWS"],
    ] as const) {
      const report = await previewOf(await workbook([sps, { ...bus, ...change }]));
      expect(report.blockers).toContainEqual(expect.stringContaining(field));
    }
    const report = await previewOf(await workbook([{ ...bus, location: "UG01" }, sps]));
    expect(report.blockers).toEqual([]);
    expect(report.issues).toContainEqual(
      expect.objectContaining({
        row: 7,
        severity: "warning",
        message: expect.stringContaining("UG01"),
      }),
    );
  });

  test("T-02 #243 · Fremde IWS- oder Gruppenzuordnung im nachfolgenden Anlagenblock sperren", async () => {
    for (const [label, value] of [
      ["IWS Code:", "B016"],
      ["Gebäudegruppe:", "229"],
    ] as const) {
      const rows = b5ControllerRows(controller).map((row) => [...row]);
      const next = rows.find((r, i) => i >= 18 && r[columnIndex("N")] === label);
      if (!next) {
        throw Error("Anlagenblock fehlt");
      }
      next[columnIndex("Q")] = value;
      const body = await writeWorkbook([{ name: b5SheetName("BAA"), rows, controller: true }]);
      expect((await previewOf(body)).blockers).toContainEqual(expect.stringContaining(value));
      expect((await applyAs(owner, body)).body).toMatchObject({ code: "BLOCKED" });
    }
  });
  test("FA-210, PR-02 #242 · Ungültiges Kürzel vor dem Anlegen sperren", async () => {
    for (const systemPart of ["R00", "Z00", "RNN", "ZNN"]) {
      const devices = [{ ...valve, systemPart }];
      const body = await workbook([
        { ...controller, plants: [{ code: 2111, name: "Raumregulierung", devices }] },
      ]);
      const report = await previewOf(body);
      expect(report.blockers).toContainEqual(
        expect.stringMatching(new RegExp(systemPart + ".*01.*99")),
      );
      expect(report.roomProposals).toEqual([]);
      expect((await applyAs(owner, body)).body).toMatchObject({ code: "BLOCKED" });
    }
  });

  test("FA-210 #232 – eindeutigen Vorschlag zeigen und falsche Bestätigung verwerfen", async () => {
    const body = await file();
    expect(await previewOf(body)).toMatchObject({
      roomProposals: [{ key: "2111 R03", number: "1-146" }],
    });
    const changed = await applyAs(owner, body, { "2111 R03": "9-999" });
    expect(changed.body).toMatchObject({ code: "APPLY_FAILED" });
  });

  test("FA-210 #232: Widersprüche in mehrfachen Excel-Geräteköpfen bleiben unabhängig von der Reihenfolge offen", async () => {
    for (const values of [
      ["1-166", "1-168"],
      ["1-168", "1-166"],
    ]) {
      const devices = values.map((textIndividual, index) => ({
        ...heater,
        textIndividual,
        objects: index === 0 ? heater.objects : [],
      }));
      const body = await workbook([
        { ...controller, plants: [{ code: 2111, name: "Raumregulierung", devices }] },
      ]);
      expect((await previewOf(body)).roomProposals).toEqual([
        { key: "2111 R03", devices: 1, number: null, texts: ["1-166", "1-168"] },
      ]);
    }
  });

  test("FA-210 #232: Abweichende Kürzel einer Doublette sperren beide Raumvorschläge unabhängig von der Zeilenfolge", async () => {
    for (const [first, second] of [
      ["R03", "R14"],
      ["R14", "R03"],
    ] as const) {
      const other = {
        ...valve,
        name: valve.name.replace("R03", "R14"),
        systemPart: "R14",
        objects: valve.objects.map((object) => ({
          ...object,
          objectName: object.objectName.replace("R03", "R14"),
        })),
      };
      const devices = [
        valve,
        other,
        { ...heater, systemPart: first },
        { ...heater, systemPart: second, objects: [] },
      ];
      const body = await workbook([
        { ...controller, plants: [{ code: 2111, name: "Raumregulierung", devices }] },
      ]);
      expect((await previewOf(body)).roomProposals).toMatchObject([
        { key: "2111 R03", number: null },
        { key: "2111 R14", number: null },
      ]);
    }
  });

  test("FA-207, PR-10: keine Anlage mit ungültiger VLAN-ID, doppelter Angabe oder unterbrochener Maske", async () => {
    for (const [body, field] of [
      [await optionalHeader(["VLAN", "4095"]), "VLAN"],
      [await optionalHeader(["VLAN", "10", "VLAN-ID", "12"]), "VLAN"],
      [await workbook([{ ...controller, subnetMask: "255.0.255.0", gateway: "" }]), "Subnetzmaske"],
    ] as const) {
      const report = await previewOf(body);
      expect(report.blockers).toContainEqual(expect.stringContaining(field));
      const blocked = await h.upload(
        owner,
        `/projects/${project}/imports/b5?checksum=${report.checksum}`,
        body,
      );
      expect(blocked.body).toMatchObject({ code: "BLOCKED" });
      expect(await currentVlan()).toBeUndefined();
    }
  });

  test("PR-20: Ungültige HW-Anzahl sperrt die Übernahme trotz gültiger Prüfsumme", async () => {
    const body = await writeWorkbook(
      secondCabinet([secondValve("ABA", "R02", 29)]).map((entry) => {
        const rows = b5ControllerRows(entry).map((row) => [...row]);
        const row = rows.find((cells, index) => index >= 18 && cells[columnIndex("AL")]);
        if (row) {
          row[columnIndex("AR")] = 1.5;
        }
        return { name: b5SheetName(entry.gaDevice), rows, controller: true };
      }),
    );
    const report = b5ImportReportSchema.parse(
      (await h.upload(owner, "/projects/" + project + "/imports/b5/preview", body)).body,
    );
    expect(report.blockers).toContainEqual(expect.stringContaining("PR-20"));
    expect(report.issues).toContainEqual(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("PR-20") }),
    );
    const blocked = await h.upload(
      owner,
      "/projects/" + project + "/imports/b5?checksum=" + report.checksum,
      body,
    );
    expect(blocked.body).toMatchObject({ code: "BLOCKED" });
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
    expect(await currentVlan()).toBe("42");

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
    // FA-406 · Die Liste erkennt den kanonischen Antrag R01 für das importierte Gerät in R03.
    const controllerB = await admin.query<{ id: string }>(
      "select id from sps_controller where letter='B'",
    );
    const list = await h.call(
      owner,
      "get",
      "/controllers/" + controllerB.rows[0]?.id + "/field-devices",
    );
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({
      devices: expect.arrayContaining([
        expect.objectContaining({ systemPart: "R03", apparatus: "Ulh", b4: "pending" }),
        expect.objectContaining({ systemPart: "R03", apparatus: "Vtl", b4: "ok" }),
      ]),
    });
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
    // Grösse pro Objekt und Bezeichnung aus der Datei bleiben erhalten (Pflichtenheft 3.2, 6.2, T-03).
    const size = await admin.query<{ size: string | null }>(
      "select size from bacnet_object where object_name = $1",
      [`${prefix}_R03Vtl14_AO01`],
    );
    expect(size.rows).toEqual([{ size: "KVS 50" }]);
    const designations = await admin.query<{ apparatus: string; apparatus_text: string | null }>(
      "select apparatus, apparatus_text from field_device order by apparatus",
    );
    expect(designations.rows).toEqual([
      { apparatus: "Tem", apparatus_text: null },
      { apparatus: "Ulh", apparatus_text: "Umluftheizung" },
      { apparatus: "Vtl", apparatus_text: null },
    ]);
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

  test("FA-302, FA-207: B5 verrät weder VLAN noch andere Schrankdaten fremder Projekte", async () => {
    const member = await h.member("planner", "extern@planer.example");
    const other = await h.signIn("extern@planer.example");
    const target = await insertId(
      h.database.admin,
      "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Nord', '2026-01-01', '2026-12-31')",
      [h.tenant],
    );
    await h.database.admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit')",
      [h.tenant, target, member],
    );
    const path = `/projects/${target}/imports/b5`;
    const input = await optionalHeader(["VLAN-ID:", "15"]);
    const visible = b5ImportReportSchema.parse(
      (await h.upload(owner, path + "/preview", input)).body,
    );
    expect(visible.blockers).toContainEqual(expect.stringContaining("anderen offenen Projekt"));
    expect(visible.controllers[0]?.differences).toContainEqual(
      expect.objectContaining({ field: "vlan", infralink: "42" }),
    );
    const expectDenied = async () => {
      for (const suffix of ["/preview", `?checksum=${visible.checksum}`]) {
        const response = await h.upload(other, path + suffix, input);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: "NOT_FOUND" });
        expect(response.body).not.toHaveProperty("controllers");
        expect(response.body).not.toHaveProperty("devices");
      }
    };
    await expectDenied();
    // FA-104: Struktur im abgeschlossenen Projekt sichtbar, aktuelle Objektliste nicht.
    const past = await insertId(
      h.database.admin,
      "insert into project (tenant_id, name, start_date, end_date,status,closed_at) values ($1,'Umbau','2025-01-01','2025-12-31','closed',now())",
      [h.tenant],
    );
    await h.database.admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1,$2,$3,'edit')",
      [h.tenant, past, member],
    );
    const cabinet = await h.database.admin.query<{ id: string }>(
      "insert into project_control_cabinet(tenant_id,project_id,control_cabinet_id) select tenant_id,$2,control_cabinet_id from project_control_cabinet where tenant_id=$1 and project_id=$3 returning control_cabinet_id as id",
      [h.tenant, past, project],
    );
    expect((await h.call(other, "get", "/cabinets/" + cabinet.rows[0]?.id)).body).toMatchObject({
      canOpenObjectLists: false,
    });
    await expectDenied();
    expect(await currentVlan()).toBe("42");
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
    expect(report.controllers).toEqual([
      { gaDevice: "BAA", exists: true, version: expect.any(Number), differences: [] },
    ]);
    expect(report.variants.every((variant) => variant.exists)).toBe(true);
  });

  test("T-02 #122: fehlender Anlagecode bei eindeutigen Objekten führt zu keinem zweiten Gerät oder Schreibzugriff", async () => {
    const sourceName = valve.name.replace("_2111_", "__");
    const input = await workbook([
      {
        ...controller,
        plants: controller.plants.map((plant) => ({
          ...plant,
          devices: [{ ...valve, name: sourceName }],
        })),
      },
    ]);
    const report = await previewOf(input);
    expect(report.devices.find((d) => d.name === sourceName)).toMatchObject({
      status: "different",
      note: expect.stringContaining("Anlagecode"),
    });
    expect(report.devices.some((d) => d.name === valve.name)).toBe(false);
    expect(
      report.devices.find((d) => d.name === sourceName)?.differences.every((d) => !d.selectable),
    ).toBe(true);
    expect(await applyChoices(owner, input, report, { default: "file", fields: {} })).toMatchObject(
      { devices: 0, objects: 0, skipped: [], updated: 0 },
    );
  });

  test("Gebäudegruppe vorhanden, Schaltschrank neu, mit MS/TP-Gerät (Review B5-Import)", async () => {
    const response = await applyAs(owner, await workbook(secondCabinet([])), {
      "2112 R01": "1-146",
    });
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

  test("FA-210 #232 – nur einzeln bestätigte Nummern übernehmen, keinen Namen erfinden, Folgeimport schützt sie", async () => {
    const body = await workbook(secondCabinet([]));
    expect(await previewOf(body)).toMatchObject({ roomProposals: [] });
    const records = await h.database.admin.query(
      `select r.index, r.name, r.room_number, d.room_number as device_room, d.text_individual
       from room r join plant p on p.id=r.plant_id
       join field_device d on d.plant_id=p.id and d.system_part = r.kind || lpad(r.index::text, 2, '0')
       where p.code=2112 order by r.index`,
    );
    expect(records.rows).toEqual([
      { index: 1, name: "", room_number: "1-146", device_room: "1-146", text_individual: "1-146" },
      { index: 2, name: "", room_number: "", device_room: null, text_individual: "1-146" },
    ]);
    const stale = await applyAs(owner, body, { "2112 R01": "1-146" });
    expect(stale.body).toMatchObject({ code: "APPLY_FAILED" });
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

  test("T-03, FA-505: Objektbezeichnung und leeres R überstehen eine Änderung der Einheit und den XLSX-Export", async () => {
    const base = secondValve("ABA", "R02", 25);
    const target = base.name + "_AO01";
    const input = (unit: string, rename = false) =>
      workbook(
        secondCabinet([
          {
            ...base,
            objects: base.objects.map((item) => ({
              ...item,
              unit,
              designation: rename
                ? {
                    systemPartText: "Bereich",
                    apparatusText: "Antrieb",
                    prefix: "Raum Klappe",
                    columnQ: "Anderer Text",
                  }
                : { systemPartText: "Zone", apparatusText: "Regler", prefix: "Raum Klappe" },
              textIndividual: "",
              description: "Raum Klappe Stellsignal",
            })),
          },
        ]),
      );
    const original = await input("V");
    expect(b5ImportReportSchema.parse((await applyAs(owner, original)).body).applied).toMatchObject(
      { devices: 1, skipped: [] },
    );
    const renamed = await previewOf(await input("V", true));
    const differences = renamed.devices.find((entry) => entry.name === base.name)?.differences;
    expect(differences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "systemPartText",
          file: "Bereich",
          infralink: "Zone",
          selectable: false,
        }),
        expect.objectContaining({
          field: "apparatusText",
          file: "Antrieb",
          infralink: "Regler",
          selectable: false,
        }),
        expect.objectContaining({
          field: "columnQ",
          file: "Anderer Text",
          infralink: "Raum Klappe",
          selectable: false,
        }),
      ]),
    );
    const changedFile = await input("%");
    const preview = await previewOf(changedFile);
    const applied = await applyChoices(owner, changedFile, preview, {
      default: "infralink",
      fields: { [target + "|unit"]: "file" },
    });
    expect(applied).toMatchObject({ updated: 1, skipped: [] });
    expect((await objectRow(target))?.unit).toBe("%");
    const result = await h.database.admin.query<{ id: string }>(
      "select c.control_cabinet_id as id from sps_controller c join bacnet_object o on o.controller_id = c.id where o.object_name = $1",
      [target],
    );
    const exported = await exportCabinet(h, owner, result.rows[0]?.id ?? "");
    const report = await compareWorkbooks(changedFile, exported);
    expect(
      report.differences.filter(
        (d) =>
          [base.name, target].includes(d.key.slice(5)) &&
          (d.kind !== "value" || ["C", "J", "K", "Q", "R", "S", "T"].includes(d.column)),
      ),
    ).toEqual([]);
  });

  test("PR-14, T-03: leere D/AO, gültige Zweitnummer und widersprüchliche Nummer im XLSX", async () => {
    const blank = secondValve("ABA", "R02", 26);
    const alias = secondValve("ABA", "R02", 27);
    const mismatch = secondValve("ABA", "R02", 28);
    const original = await workbook(
      secondCabinet([
        {
          ...blank,
          objects: blank.objects.map((item) => ({
            ...item,
            blankState: { text: true, reference: true },
          })),
        },
        {
          ...alias,
          objects: alias.objects.map((item) => ({
            ...item,
            stateText: "Aus; Ein",
            stateTextReference: 1099,
          })),
        },
        {
          ...mismatch,
          objects: mismatch.objects.map((item) => ({
            ...item,
            stateText: "Aus; Ein",
            stateTextReference: 1002,
          })),
        },
      ]),
    );
    const preview = await previewOf(original);
    expect(preview.issues.filter((issue) => issue.message.includes("PR-14"))).toMatchObject([
      { message: expect.stringContaining("1002") },
    ]);
    expect(
      await applyChoices(owner, original, preview, { default: "infralink", fields: {} }),
    ).toMatchObject({ devices: 3, skipped: [] });
    const edited = await workbook(
      secondCabinet([
        {
          ...alias,
          objects: alias.objects.map((item) => ({
            ...item,
            unit: "%",
            stateText: "Aus; Ein",
            stateTextReference: 1099,
          })),
        },
      ]),
    );
    expect(
      await applyChoices(owner, edited, await previewOf(edited), { default: "file", fields: {} }),
    ).toMatchObject({ updated: 1, skipped: [] });
    const result = await h.database.admin.query<{ id: string }>(
      "select c.control_cabinet_id as id from sps_controller c join bacnet_object o on o.controller_id = c.id where o.object_name = $1",
      [blank.name + "_AO01"],
    );
    const report = await compareWorkbooks(
      original,
      await exportCabinet(h, owner, result.rows[0]?.id ?? ""),
    );
    const targets = [blank, alias, mismatch].map((item) => "name:" + item.name + "_AO01");
    expect(
      report.differences.filter(
        (d) =>
          targets.includes(d.key) && (d.kind !== "value" || d.column === "D" || d.column === "AO"),
      ),
    ).toMatchObject([{ key: targets[2], column: "AO", original: 1002, exported: 1001 }]);
    expect(report.b2.exported.invalid).toEqual([]);
    // T-03, PR-14: später ergänzte Geräte behalten die aktuelle Berechnung.
    const historical = await compareWorkbooks(
      original,
      await exportCabinet(h, owner, result.rows[0]?.id ?? "", "b5-reference"),
    );
    expect(
      historical.differences.filter((d) => d.key === targets[2] && d.column === "AO"),
    ).toMatchObject([{ original: 1002, exported: 1001 }]);

    const repeat = await workbook(
      secondCabinet([
        blank,
        {
          ...alias,
          objects: alias.objects.map((item) => ({
            ...item,
            unit: "%",
            stateText: "Aus; Ein",
            stateTextReference: 1001,
          })),
        },
      ]),
    );
    const retry = await previewOf(repeat);
    expect(
      retry.devices
        .flatMap((entry) => entry.differences)
        .filter((difference) => difference.field === "stateText"),
    ).toHaveLength(2);
    expect(await applyChoices(owner, repeat, retry, { default: "file", fields: {} })).toMatchObject(
      { updated: 2, skipped: [] },
    );
    const after = await compareWorkbooks(
      repeat,
      await exportCabinet(h, owner, result.rows[0]?.id ?? ""),
    );
    expect(
      after.differences.filter(
        (diff) => targets.slice(0, 2).includes(diff.key) && ["D", "AO"].includes(diff.column),
      ),
    ).toEqual([]);
  });

  test("T-03: Abweichender Raumcode zeigt Quelle und Ziel und wird bei Wiederholung nicht erneut angelegt", async () => {
    const device = secondValve("ABA", "R02", 14);
    const original = device.name.replace("R02", "R01") + "_AO01";
    const target = device.name + "_AO01";
    const input = await workbook(
      secondCabinet([
        {
          ...device,
          objects: [
            ...device.objects.map((item) => ({ ...item, objectName: original })),
            object({
              objectName: device.name + "_AI01",
              type: "AI",
              address: 1,
              textFix: "Rueckmeldung",
              description: "Raum Ventil 1-146 Rueckmeldung",
              textIndividual: "1-146",
            }),
          ],
        },
      ]),
    );
    const preview = await previewOf(input);
    expect(preview.devices.find((entry) => entry.name === device.name)?.differences).toEqual([
      {
        key: expect.stringMatching(/^objectName[|][0-9a-f]{64}$/),
        field: "objectName",
        file: original,
        infralink: target,
        selectable: false,
      },
    ]);
    expect(
      preview.issues.some(
        (issue) => issue.message.includes(original) && issue.message.includes(target),
      ),
    ).toBe(true);
    const key = preview.devices.find((entry) => entry.name === device.name)?.differences[0]?.key;
    if (!key) {
      throw new Error("Namensabweichung fehlt");
    }
    for (const side of ["file", "infralink"] as const) {
      const unconfirmed = await applyChoices(owner, input, preview, { default: side, fields: {} });
      expect(unconfirmed).toMatchObject({
        devices: 0,
        skipped: [{ name: device.name, reason: expect.stringContaining("nicht bestätigt") }],
      });
      expect(await objectRow(target)).toBeUndefined();
    }
    const applied = await applyChoices(owner, input, preview, {
      default: "infralink",
      fields: { [key]: "infralink" },
    });
    expect(applied).toMatchObject({ devices: 1, objects: 2, skipped: [] });
    const repeat = await previewOf(input);
    const repeated = repeat.devices.find((entry) => entry.name === device.name);
    expect(repeated?.note).toBeTruthy();
    expect(repeated?.differences).toContainEqual(
      expect.objectContaining({ field: "objectName", file: original, infralink: target }),
    );
    expect(repeated?.differences.every((difference) => !difference.selectable)).toBe(true);
    expect(await applyChoices(owner, input, repeat, { default: "file", fields: {} })).toMatchObject(
      { devices: 0, updated: 0 },
    );
    const rows = await h.database.admin.query<{ object_name: string; changed_by_code: string }>(
      "select object_name, changed_by_code from bacnet_object where object_name in ($1,$2)",
      [original, target],
    );
    expect(rows.rows).toEqual([{ object_name: target, changed_by_code: "SPAU0027" }]);
  });

  test("PR-01: kollidierende Zielnamen überspringen nur das betroffene Feldgerät", async () => {
    const conflict = secondValve("ABA", "R02", 15);
    const other = secondValve("ABA", "R02", 16);
    const duplicated = {
      ...conflict,
      objects: conflict.objects.flatMap((item) => [
        item,
        { ...item, objectName: item.objectName.replace("R02", "R01") },
      ]),
    };
    const body = await workbook(secondCabinet([duplicated, other]));
    const report = await previewOf(body);
    expect(report.devices.find((entry) => entry.name === conflict.name)?.note).toContain("PR-01");
    const applied = await applyChoices(owner, body, report, { default: "file", fields: {} });
    expect(applied).toMatchObject({
      devices: 1,
      objects: 1,
      skipped: [{ name: conflict.name, reason: expect.stringContaining("PR-01") }],
    });
    expect(await objectRow(conflict.name + "_AO01")).toBeUndefined();
    expect(await objectRow(other.name + "_AO01")).toBeDefined();
  });

  test("NFA-105 · T-02 · FA-704 · Fehler einer Objektzeile isoliert nur das zugehörige neue Gerät", async () => {
    const devices = [61, 62, 63].map((position) => secondValve("ABA", "R02", position));
    const names = devices.map((device) => device.name + "_AO01");
    const body = await workbook(secondCabinet(devices));
    const admin = h.database.admin;
    const count = async () =>
      Number(
        (
          await admin.query<{ count: string }>(
            "select count(*) from domain_event where entity='b5_import'",
          )
        ).rows[0]?.count,
      );
    const before = await count();
    // Ein Datenbankkonflikt nach positiver Vorschau darf weder Geräte ohne Objekte noch Teilhistorien hinterlassen.
    const preview = await previewOf(body);
    await admin.query(
      "alter table bacnet_object add constraint test_t11_fault check(object_name <> 'B015_228_2112_ABA_R02Vtl62_AO01') not valid",
    );
    try {
      const applied = await applyChoices(owner, body, preview, {
        default: "infralink",
        fields: {},
      });
      expect(applied).toMatchObject({
        devices: 2,
        objects: 2,
        skipped: [{ name: devices[1]?.name, reason: "CHECK_FAILED" }],
      });
      expect(await count()).toBe(before + 1);
      const rows = await admin.query(`select d.position,o.object_name,
          (select count(*)::int from audit_log where entity='field_device' and entity_id=d.id and operation='create') devices,
          (select count(*)::int from audit_log where entity='bacnet_object' and entity_id=o.id and operation='create') objects
        from field_device d left join bacnet_object o on o.field_device_id=d.id
        where d.position between 61 and 63 and d.system_part='R02' and d.apparatus='Vtl' order by d.position`);
      expect(rows.rows).toEqual([
        { position: 61, object_name: names[0], devices: 1, objects: 1 },
        { position: 63, object_name: names[2], devices: 1, objects: 1 },
      ]);
    } finally {
      await admin.query("alter table bacnet_object drop constraint test_t11_fault");
    }
    expect(b5ImportReportSchema.parse((await applyAs(owner, body)).body).applied).toMatchObject({
      devices: 1,
      objects: 1,
      skipped: [],
    });
    expect(b5ImportReportSchema.parse((await applyAs(owner, body)).body).applied).toMatchObject({
      devices: 0,
      objects: 0,
      skipped: [],
    });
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
      deviceName: "B016_228_1113_" + entry.gaDevice,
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

/** Datei mit geänderten Werten: Einheit AO01, Kopf-Description und ein zusätzliches Objekt BI02 an der Umluftheizung. */
function changed(): B5Controller {
  const [plant] = controller.plants;
  if (plant === undefined) {
    throw new Error("Anlage fehlt");
  }
  const devices = plant.devices.map((entry) => {
    if (entry.name === valve.name) {
      return {
        ...entry,
        objects: entry.objects.map((item) =>
          item.objectName.endsWith("_AO01") ? { ...item, unit: "%" } : item,
        ),
      };
    }
    if (entry.name === heater.name) {
      return {
        ...entry,
        objects: [
          ...entry.objects,
          object({
            objectName: `${prefix}_R03Ulh01_BI02`,
            description: "Raum Umluftheizung 1-146 Störung",
            type: "BI",
            address: 2,
            textIndividual: "1-146",
            textFix: "Störung",
            hwPoints: { DI: 1 },
          }),
        ],
      };
    }
    return entry;
  });
  return {
    ...controller,
    description: "Klimazentrale Busgate Süd Ost",
    plants: [{ ...plant, devices }],
  };
}

async function previewOf(body: Buffer) {
  return b5ImportReportSchema.parse(
    (await h.upload(owner, `/projects/${project}/imports/b5/preview`, body)).body,
  );
}

function versionsOf(report: ReturnType<typeof b5ImportReportSchema.parse>) {
  return {
    devices: Object.fromEntries(
      report.devices.flatMap((entry) =>
        entry.version === null ? [] : [[entry.name, entry.version]],
      ),
    ),
    controllers: Object.fromEntries(
      report.controllers.flatMap((entry) =>
        entry.version === null ? [] : [[entry.gaDevice, entry.version]],
      ),
    ),
  };
}

async function unitOfValve(): Promise<string | null> {
  const row = await h.database.admin.query<{ unit: string | null }>(
    "select unit from bacnet_object where object_name = $1",
    [`${prefix}_R03Vtl14_AO01`],
  );
  return row.rows[0]?.unit ?? null;
}

describe("Abgleich vorhandener Daten (6.2, ADR 0007, zweiter Schritt)", () => {
  const unitKey = `${prefix}_R03Vtl14_AO01|unit`;
  const extraKey = `${prefix}_R03Ulh01_BI02|object`;

  test("FA-207, 6.2: VLAN nur ausdrücklich und mit passender Version übernehmen", async () => {
    const key = "BAA|vlan";
    const body = await optionalHeader(["VLAN:", "4094"]);
    const report = await previewOf(body);
    expect(report.controllers[0]?.differences).toEqual([
      expect.objectContaining({
        field: "vlan",
        key,
        selectable: true,
        file: "4094",
        infralink: "42",
      }),
    ]);
    const apply = async (selected: boolean, stale = false) => {
      const versions = versionsOf(report);
      const result = await h
        .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
        .field(
          "choices",
          JSON.stringify({
            default: "infralink",
            fields: selected ? { [key]: "file" } : {},
            versions: stale ? { ...versions, controllers: { BAA: 999 } } : versions,
          }),
        );
      return b5ImportReportSchema.parse(result.body).applied;
    };
    expect(await apply(false)).toMatchObject({ updated: 0 });
    expect(await apply(true, true)).toMatchObject({
      updated: 0,
      skipped: [{ name: "BAA", reason: "seit der Vorschau geändert" }],
    });
    expect(await currentVlan()).toBe("42");
    expect(await apply(true)).toMatchObject({ updated: 1, skipped: [] });
    expect(await currentVlan()).toBe("4094");
    for (const source of [
      body,
      await workbook([controller]),
      await optionalHeader(["", "12"]),
      await optionalHeader(["VLAN", ""]),
    ]) {
      const again = await previewOf(source);
      expect(again.controllers[0]?.differences.filter((diff) => diff.selectable)).toEqual([]);
      expect(again.blockers).toEqual([]);
    }
    expect((await previewOf(await optionalHeader(["VLAN", "2e3"]))).blockers).toContainEqual(
      expect.stringContaining("VLAN"),
    );
  });

  test("Vorschau zeigt wählbare Abweichungen; Description ist nicht wählbar", async () => {
    const report = await previewOf(await workbook([changed()]));
    const valveReport = report.devices.find((entry) => entry.name === valve.name);
    expect(valveReport?.status).toBe("different");
    expect(valveReport?.differences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: unitKey, file: "%", infralink: "V", selectable: true }),
      ]),
    );
    expect(report.controllers[0]?.differences).toEqual([
      expect.objectContaining({ field: "description", selectable: true }),
    ]);
    const heaterReport = report.devices.find((entry) => entry.name === heater.name);
    expect(heaterReport?.differences).toEqual([
      expect.objectContaining({ key: extraKey, selectable: true }),
    ]);
  });

  test("Grundwahl InfraLink: nichts ändert sich", async () => {
    const body = await workbook([changed()]);
    const report = await previewOf(body);
    const response = await h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
      .field(
        "choices",
        JSON.stringify({ default: "infralink", fields: {}, versions: versionsOf(report) }),
      );
    expect(b5ImportReportSchema.parse(response.body).applied).toMatchObject({ updated: 0 });
    expect(await unitOfValve()).toBe("V");
  });

  test("seit der Vorschau geändert: nicht übernommen", async () => {
    const body = await workbook([changed()]);
    const report = await previewOf(body);
    const versions = versionsOf(report);
    const response = await h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
      .field(
        "choices",
        JSON.stringify({
          default: "infralink",
          fields: { [unitKey]: "file" },
          versions: { ...versions, devices: { ...versions.devices, [valve.name]: 999 } },
        }),
      );
    expect(b5ImportReportSchema.parse(response.body).applied?.skipped).toEqual([
      { name: valve.name, reason: "seit der Vorschau geändert" },
    ]);
    expect(await unitOfValve()).toBe("V");
  });

  test("gesperrtes Feldgerät: in der Vorschau markiert, nicht übernommen (FA-706)", async () => {
    await h.database.admin.query(
      `insert into field_device_lock (tenant_id, field_device_id, user_id, connection_id, expires_at)
         select tenant_id, field_device_id, $1, 'test', now() + interval '2 minutes'
           from bacnet_object where object_name = $2`,
      [plannerUser, `${prefix}_R03Vtl14_AO01`],
    );
    const body = await workbook([changed()]);
    const report = await previewOf(body);
    expect(report.devices.find((entry) => entry.name === valve.name)?.lockedBy).not.toBeNull();
    const response = await h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
      .field(
        "choices",
        JSON.stringify({
          default: "infralink",
          fields: { [unitKey]: "file" },
          versions: versionsOf(report),
        }),
      );
    expect(b5ImportReportSchema.parse(response.body).applied?.skipped).toEqual([
      { name: valve.name, reason: expect.stringContaining("FA-706") },
    ]);
    expect(await unitOfValve()).toBe("V");
    await h.database.admin.query("delete from field_device_lock");
  });

  test("Grundwahl Datei: Einheit, Kopfdaten und zusätzliches Objekt übernommen, ein Ereignis", async () => {
    const body = await workbook([changed()]);
    const report = await previewOf(body);
    const before = await h.database.admin.query<{ seq: string }>(
      "select coalesce(max(seq), 0) as seq from domain_event",
    );
    const response = await h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
      .field(
        "choices",
        JSON.stringify({ default: "file", fields: {}, versions: versionsOf(report) }),
      );
    const applied = b5ImportReportSchema.parse(response.body).applied;
    expect(applied).toMatchObject({ updated: 3, skipped: [] });
    expect(await unitOfValve()).toBe("%");
    // Speichern über den Abgleich behält Grösse und Bezeichnung aus der Datei (3.2, 6.2).
    const kept = await h.database.admin.query<{ size: string | null }>(
      "select size from bacnet_object where object_name = $1",
      [`${prefix}_R03Vtl14_AO01`],
    );
    expect(kept.rows).toEqual([{ size: "KVS 50" }]);
    const heaterText = await h.database.admin.query<{ description: string }>(
      "select description from bacnet_object where object_name = $1",
      [`${prefix}_R03Ulh01_BO01`],
    );
    expect(heaterText.rows[0]?.description).toBe("Raum Umluftheizung 1-146 Freigabe");
    const controllerRow = await h.database.admin.query<{ description: string }>(
      "select description from sps_controller where letter = 'B'",
    );
    expect(controllerRow.rows[0]?.description).toBe("Klimazentrale Busgate Süd Ost");
    expect(await currentVlan()).toBe("4094");
    const extra = await h.database.admin.query<{ origin: string }>(
      "select origin from bacnet_object where object_name = $1",
      [`${prefix}_R03Ulh01_BI02`],
    );
    expect(extra.rows).toEqual([{ origin: "custom" }]);
    const events = await h.database.admin.query<{ entity: string }>(
      "select entity from domain_event where seq > $1 order by seq",
      [before.rows[0]?.seq ?? "0"],
    );
    expect(events.rows).toEqual([{ entity: "b5_import" }]);
    const again = await previewOf(body);
    expect(again.devices.filter((entry) => entry.status === "different")).toEqual([]);
    expect(again.controllers[0]?.differences).toEqual([]);
  });

  test("Fehler im Savepoint: nur dieses Gerät bleibt, das andere wird abgeglichen (PR-14)", async () => {
    const body = await workbook([
      withObjects(changed(), (name, item) => {
        if (name === valve.name && item.objectName.endsWith("_AO01")) {
          return { ...item, notificationClass: 977 };
        }
        return name === heater.name && item.objectName.endsWith("_BI02")
          ? { ...item, textFix: "Störung neu", description: "Raum Umluftheizung 1-146 Störung neu" }
          : item;
      }),
    ]);
    const before = await objectRow(`${prefix}_R03Vtl14_AO01`);
    const report = await previewOf(body);
    const applied = await applyChoices(owner, body, report, { default: "file", fields: {} });
    expect(applied?.updated).toBe(1);
    expect(applied?.skipped).toEqual([
      { name: valve.name, reason: expect.stringContaining("PR-14") },
    ]);
    expect(await objectRow(`${prefix}_R03Vtl14_AO01`)).toEqual(before);
    expect((await objectRow(`${prefix}_R03Ulh01_BI02`))?.text_fix).toBe("Störung neu");
  });

  test("Einzelwahl übersteuert die Grundwahl", async () => {
    const body = await workbook([
      withObjects(changed(), (name, item) =>
        name === valve.name ? { ...item, unit: item.type === "AO" ? "K" : "mA" } : item,
      ),
    ]);
    const report = await previewOf(body);
    await applyChoices(owner, body, report, {
      default: "file",
      fields: { [`${prefix}_R03Vtl14_AO01|unit`]: "infralink" },
    });
    expect((await objectRow(`${prefix}_R03Vtl14_AO01`))?.unit).toBe("%");
    expect((await objectRow(`${prefix}_R03Vtl14_AI01`))?.unit).toBe("mA");
  });

  test("freigegebener Controller: Kopfdaten und Geräte bleiben, mit Grund", async () => {
    await h.database.admin.query(
      "update sps_controller set status = 'released-phase-3' where letter = 'B'",
    );
    const file = withObjects(
      { ...changed(), description: "Klimazentrale Busgate Süd West" },
      (name, item) => (name === valve.name && item.type === "AO" ? { ...item, unit: "K" } : item),
    );
    const body = await workbook([file]);
    const report = await previewOf(body);
    const applied = await applyChoices(owner, body, report, { default: "file", fields: {} });
    expect(applied?.skipped).toEqual(
      expect.arrayContaining([
        { name: "BAA", reason: expect.stringContaining("freigegeben") },
        { name: valve.name, reason: expect.stringContaining("keine Berechtigung") },
      ]),
    );
    expect((await objectRow(`${prefix}_R03Vtl14_AO01`))?.unit).toBe("%");
    await h.database.admin.query("update sps_controller set status = 'draft' where letter = 'B'");
  });

  test("Planer in der Ausführung: keine Berechtigung, nichts geändert", async () => {
    await h.database.admin.query(
      "update sps_controller set status = 'execution-phase-5' where letter = 'B'",
    );
    const body = await workbook([
      withObjects(changed(), (name, item) =>
        name === valve.name && item.type === "AO" ? { ...item, unit: "K" } : item,
      ),
    ]);
    const report = b5ImportReportSchema.parse(
      (await h.upload(planner, `/projects/${project}/imports/b5/preview`, body)).body,
    );
    const applied = await applyChoices(planner, body, report, { default: "file", fields: {} });
    expect(applied?.skipped).toEqual([
      { name: valve.name, reason: expect.stringContaining("keine Berechtigung") },
    ]);
    expect((await objectRow(`${prefix}_R03Vtl14_AO01`))?.unit).toBe("%");
    await h.database.admin.query("update sps_controller set status = 'draft' where letter = 'B'");
  });

  test("Objektname doppelt in der Datei: Gerät nicht wählbar, bleibt unverändert", async () => {
    const file = changed();
    const [plant] = file.plants;
    if (plant === undefined) {
      throw new Error("Anlage fehlt");
    }
    const duplicated: B5Controller = {
      ...file,
      plants: [
        {
          ...plant,
          devices: plant.devices.map((entry) =>
            entry.name === valve.name
              ? {
                  ...entry,
                  objects: entry.objects.flatMap((item) =>
                    item.objectName.endsWith("_AO01") ? [item, { ...item, unit: "X" }] : [item],
                  ),
                }
              : entry,
          ),
        },
      ],
    };
    const body = await workbook([duplicated]);
    const report = await previewOf(body);
    const entry = report.devices.find((item) => item.name === valve.name);
    expect(entry?.note).toBe("Objektname doppelt in der Datei");
    expect(entry?.differences.every((difference) => !difference.selectable)).toBe(true);
    await applyChoices(owner, body, report, { default: "file", fields: {} });
    expect((await objectRow(`${prefix}_R03Vtl14_AO01`))?.unit).toBe("%");
  });

  test("ungültige Wahl: 400", async () => {
    const body = await workbook([changed()]);
    const report = await previewOf(body);
    const response = await h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
      .field("choices", JSON.stringify({ default: "beides" }));
    expect(response.status).toBe(400);
  });
});

function withObjects(
  file: B5Controller,
  update: (device: string, item: B5Object) => B5Object,
): B5Controller {
  return {
    ...file,
    plants: file.plants.map((plant) => ({
      ...plant,
      devices: plant.devices.map((entry) => ({
        ...entry,
        objects: entry.objects.map((item) => update(entry.name, item)),
      })),
    })),
  };
}

async function objectRow(name: string) {
  const row = await h.database.admin.query<{
    unit: string | null;
    notification_class: number | null;
    text_fix: string;
    version: number;
  }>(
    `select o.unit, o.notification_class, o.text_fix, d.version from bacnet_object o
       join field_device d on d.id = o.field_device_id where o.object_name = $1`,
    [name],
  );
  return row.rows[0];
}

async function applyChoices(
  agent: TestAgent,
  body: Buffer,
  report: ReturnType<typeof b5ImportReportSchema.parse>,
  choices: { readonly default: "file" | "infralink"; readonly fields: Record<string, string> },
) {
  const response = await h
    .upload(agent, `/projects/${project}/imports/b5?checksum=${report.checksum}`, body)
    .field("choices", JSON.stringify({ ...choices, versions: versionsOf(report) }));
  expect(response.status).toBe(200);
  return b5ImportReportSchema.parse(response.body).applied;
}

test("T-03, PR-14 – Referenz bewahrt die B2-Nummer des Erstimports für ein neues Controllerblatt", async () => {
  const device = secondValve("CAA", "R02", 12);
  const original = await workbook([
    {
      ...controller,
      cabinetNumber: "228_1112_00",
      firstPlant: 1112,
      gaDevice: "CAA",
      deviceName: "B015_228_1112_CAA",
      deviceInstance: 1_510_228,
      plants: [
        {
          code: 2112,
          name: "Raum Nord",
          devices: [
            {
              ...device,
              objects: device.objects.map((o) => ({
                ...o,
                stateText: "Aus; Ein",
                stateTextReference: 1002,
              })),
            },
          ],
        },
      ],
    },
  ]);
  const response = await applyAs(owner, original);
  expect(response.status).toBe(200);
  expect(b5ImportReportSchema.parse(response.body).applied).toMatchObject({
    devices: 1,
    skipped: [],
  });
  const result = await h.database.admin.query<{ id: string }>(
    "select id from control_cabinet where first_plant=1112",
  );
  const cabinet = result.rows[0]?.id ?? "";
  const ref = await compareWorkbooks(
    original,
    await exportCabinet(h, owner, cabinet, "b5-reference"),
  );
  const regular = await compareWorkbooks(original, await exportCabinet(h, owner, cabinet));
  expect(
    ref.differences.filter((d) => d.sheet === b5SheetName("CAA") && d.column === "AO"),
  ).toEqual([]);
  // FA-101 – auch mit widersprüchlichem Kontext keine Referenzen aus der aktiven RLS-Sicht liefern.
  await inTenantTransaction(h.database.app.db, h.tenant, async (tx) => {
    const foreign = h.tenant === h.database.tenantA ? h.database.tenantB : h.database.tenantA;
    const data = new ExportDataRepository();
    const cabinets = new CabinetRepository();
    expect(await cabinets.hasB5Reference(tx, cabinet, h.tenant)).toBe(true);
    expect(await cabinets.hasB5Reference(tx, cabinet, foreign)).toBe(false);
    expect(await data.references(tx, cabinet, foreign)).toEqual([]);
    const dump = await data.tenantData(tx, foreign, async () => {
      throw new Error("Fremder Katalog");
    });
    expect(dump.tenant).toBeUndefined();
    expect(
      Object.values(dump)
        .filter(Array.isArray)
        .every((items) => items.length === 0),
    ).toBe(true);
  });
  expect(ref.b2.exported.invalid).toMatchObject([{ reference: 1002 }]);
  expect(regular.b2.exported.invalid).toEqual([]);
});

const referenceSheet = (gaDevice: string, mismatch = false): B5Controller => {
  const device = secondValve(gaDevice, "R02", 17);
  return {
    ...controller,
    cabinetNumber: "228_1112_00",
    firstPlant: 1112,
    gaDevice,
    deviceName: "B015_228_1112_" + gaDevice,
    deviceInstance: gaDevice.startsWith("D") ? 1_511_228 : 1_512_228,
    plants: [
      {
        code: 2112,
        name: "Raum Nord",
        devices: [
          {
            ...device,
            objects: device.objects.map((item) =>
              mismatch ? { ...item, objectName: item.objectName.replace("R02", "R01") } : item,
            ),
          },
        ],
      },
    ],
  };
};
const storedReferences = async () =>
  (
    await h.database.admin.query<{ ga: string; id: string }>(
      "select ga_device as ga,id from b5_reference where tenant_id=$1 and ga_device in ('DAA','DBA','EAA') order by ga_device",
      [h.tenant],
    )
  ).rows;

test("T-03, ADR 0008 – nur ein unvollständiges MS/TP-Blatt zurückstellen, eigene Herkunft je Blatt bewahren", async () => {
  const original = await workbook([
    referenceSheet("DAA"),
    referenceSheet("DBA", true),
    referenceSheet("EAA"),
  ]);
  const first = await applyAs(owner, original);
  expect(first.status).toBe(200);
  expect(b5ImportReportSchema.parse(first.body).applied).toMatchObject({
    devices: 2,
    skipped: [{ reason: expect.stringContaining("nicht bestätigt") }],
  });
  const before = await storedReferences();
  expect(before.map((ref) => ref.ga)).toEqual(["DAA", "EAA"]);
  const retry = await workbook([
    referenceSheet("DAA"),
    referenceSheet("DBA"),
    referenceSheet("EAA"),
  ]);
  const response = await applyAs(owner, retry);
  expect(response.status).toBe(200);
  expect(b5ImportReportSchema.parse(response.body).applied).toMatchObject({
    devices: 1,
    skipped: [],
  });
  const after = await storedReferences();
  expect(after.map((ref) => ref.ga)).toEqual(["DAA", "DBA", "EAA"]);
  expect(after.filter((ref) => ref.ga !== "DBA")).toEqual(before);
});

test("FA-209, T-03: ABA und ABB behalten ihre Geräteart, den Blattnamen und ihre eigene Bezeichnung in C6", async () => {
  const bus = { ...referenceSheet("ABB"), description: "Raumregler Nord" };
  const input = await workbook([...secondCabinet([]), bus]);
  const preview = await previewOf(input);
  expect(preview.blockers).toEqual([]);
  expect(preview.structure.filter(({ kind }) => kind === "mstp")).toEqual([
    { kind: "mstp", label: "ABA", exists: true },
    { kind: "mstp", label: "ABB", exists: false },
  ]);
  expect(
    await applyChoices(owner, input, preview, { default: "infralink", fields: {} }),
  ).toMatchObject({ devices: 1, skipped: [] });
  const cabinet = await h.database.admin.query<{ id: string; name: string; ga: string }>(
    `select c.control_cabinet_id as id,m.name,c.letter||m.letter||m.device_type_letter as ga
    from mstp_device m join sps_controller c on m.controller_id=c.id join field_device d on d.mstp_device_id=m.id
    join bacnet_object o on o.field_device_id=d.id where o.object_name='B015_228_2112_ABB_R02Vtl17_AO01'`,
  );
  expect(cabinet.rows).toEqual([{ id: expect.any(String), name: bus.description, ga: "ABB" }]);
  const reimport = await previewOf(input);
  expect(reimport.structure.find(({ label }) => label === "ABB")?.exists).toBe(true);
  expect(reimport.devices.find(({ name }) => name.includes("_ABB_"))?.status).not.toBe("new");
  const sheets = await readSheetsStartingWith(
    await exportCabinet(h, owner, cabinet.rows[0]?.id ?? ""),
    "Projekt Controller",
  );
  if (!sheets.ok) {
    throw Error(sheets.error.code);
  }
  const cell = (ga: string, row: number) =>
    sheets.value.find(({ name }) => name === b5SheetName(ga))?.rows[row - 1]?.[columnIndex("C")];
  expect(cell("AAA", 6)).toBe("Schaltschrank Busgate Nord");
  expect(cell("ABA", 2)).toBe("ABA");
  expect(cell("ABB", 2)).toBe("ABB");
  expect(cell("ABB", 6)).toBe(bus.description);
});

test("FA-209: Mehrdeutige oder nicht abbildbare Kennungen werden nicht dem falschen GA-Gerät zugeordnet", async () => {
  for (const ga of ["A", "AAB", "A0Z", "ABAA"]) {
    const body = await workbook([{ ...referenceSheet(ga), plants: [] }]);
    const preview = await previewOf(body);
    expect(preview.blockers, ga).toContainEqual(expect.stringContaining("GA-Gerät"));
  }
  const sheet = referenceSheet("ACA");
  const duplicate = await writeWorkbook(
    ["Nord", "Süd"].map((suffix) => ({
      name: b5SheetName("ACA") + " " + suffix,
      rows: b5ControllerRows(sheet),
      controller: true,
    })),
  );
  expect((await previewOf(duplicate)).blockers).toContainEqual(expect.stringContaining("mehrfach"));
});

test("FA-209, 6.2: auch leere neue Busblätter erfordern einen Controller im Entwurf", async () => {
  const admin = h.database.admin;
  const bus = await workbook([{ ...referenceSheet("ACA"), plants: [] }]);
  for (const [status, agent] of [
    ["released-phase-3", planner],
    ["execution-phase-5", owner],
  ] as const) {
    await admin.query("update sps_controller set status=$1 where letter='A'", [status]);
    try {
      const preview = b5ImportReportSchema.parse(
        (await h.upload(agent, `/projects/${project}/imports/b5/preview`, bus)).body,
      );
      expect(preview.blockers, status).toContainEqual(
        expect.stringContaining("nicht mehr im Entwurf"),
      );
      const applied = await h.upload(
        agent,
        `/projects/${project}/imports/b5?checksum=${preview.checksum}`,
        bus,
      );
      expect(applied.status).toBe(409);
      expect(applied.body).toMatchObject({ code: "BLOCKED" });
    } finally {
      await admin.query("update sps_controller set status='draft' where letter='A'");
    }
  }
  expect((await admin.query("select id from mstp_device where letter='C'")).rowCount).toBe(0);
  const draft = await previewOf(bus);
  expect(draft.controllers).toEqual([
    expect.objectContaining({ gaDevice: "AAA", version: expect.any(Number), differences: [] }),
  ]);
  const noPreview = await h.upload(
    owner,
    `/projects/${project}/imports/b5?checksum=${draft.checksum}`,
    bus,
  );
  expect(noPreview.status).toBe(409);
  expect(noPreview.body).toMatchObject({
    code: "APPLY_FAILED",
    message: expect.stringContaining("erneut prüfen"),
  });
  expect(await applyChoices(owner, bus, draft, { default: "infralink", fields: {} })).toMatchObject(
    { structure: 1, devices: 0 },
  );
});

test("FA-208, FA-708: ein veralteter B5-Import hängt eine inzwischen entfernte Anlage nicht wieder an", async () => {
  const result = await h.database.admin.query<{ id: string }>(
    "select control_cabinet_id as id from sps_controller where letter='A'",
  );
  const id = result.rows[0]?.id ?? "";
  const cabinet = async () =>
    cabinetDetailSchema.parse((await h.call(owner, "get", "/cabinets/" + id)).body);
  const plant = plantSchema.parse(
    (
      await h.call(owner, "post", "/cabinets/" + id + "/plants", {
        code: 2114,
        name: "Besprechung",
      })
    ).body,
  );
  const original = (await cabinet()).controllers.find(({ letter }) => letter === "A");
  if (!original) {
    throw Error("AAA fehlt");
  }
  const assign = async (version: number, plantIds: ReadonlyArray<string>) =>
    h.call(owner, "put", "/controllers/" + original.id + "/plants", { version, plantIds });
  expect((await assign(original.version, [...original.plantIds, plant.id])).status).toBe(204);
  const device = secondValve("AAA", "R02", 18, 2114);
  const input = await workbook([
    {
      ...referenceSheet("AAA"),
      deviceInstance: original.deviceInstance ?? undefined,
      description: "Stand der Datei",
      plants: [{ code: 2114, name: "Besprechung", devices: [device] }],
    },
  ]);
  const preview = await previewOf(input);
  expect(preview.blockers).toEqual([]);
  const versions = versionsOf(preview);
  expect(versions.controllers.AAA).toBe(original.version + 1);
  expect((await assign(original.version + 1, original.plantIds)).status).toBe(204);
  const stale = await h
    .upload(owner, `/projects/${project}/imports/b5?checksum=${preview.checksum}`, input)
    .field("choices", JSON.stringify({ default: "file", fields: {}, versions }));
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({
    code: "APPLY_FAILED",
    message: expect.stringContaining("seit der Vorschau geändert"),
  });
  const after = (await cabinet()).controllers.find(({ letter }) => letter === "A");
  expect(after?.version).toBe(original.version + 2);
  expect(after?.plantIds).toEqual(original.plantIds);
  expect(after?.description).toBe(original.description);
  expect(
    (await h.database.admin.query("select id from field_device where plant_id=$1", [plant.id]))
      .rowCount,
  ).toBe(0);
  const next = await previewOf(input);
  expect(
    await applyChoices(owner, input, next, { default: "infralink", fields: {} }),
  ).toMatchObject({ devices: 1, skipped: [] });
  expect((await cabinet()).controllers.find(({ letter }) => letter === "A")?.plantIds).toContain(
    plant.id,
  );
});

test("FA-207, FA-209: VLAN auf einzelnen Busblättern gilt allein für die zugehörige SPS", async () => {
  const bus = { ...referenceSheet("ABA"), plants: [], description: "Keine SPS-Beschreibung" };
  const bad = await previewOf(await optionalHeader(["VLAN-ID", "4095"], bus));
  expect(bad.blockers).toContainEqual(expect.stringContaining("VLAN-ID"));
  const single = await optionalHeader(["VLAN-ID", "00077"], bus);
  const report = await previewOf(single);
  expect(report.blockers).toEqual([]);
  expect(report.controllers).toMatchObject([
    { gaDevice: "AAA", differences: [{ key: "AAA|vlan", file: "77", selectable: true }] },
  ]);
  expect(await applyChoices(owner, single, report, { default: "file", fields: {} })).toMatchObject({
    updated: 1,
    skipped: [],
  });
  const record = await h.database.admin.query<{ vlan: string; description: string }>(
    "select vlan,description from sps_controller where letter='A'",
  );
  expect(record.rows).toEqual([{ vlan: "77", description: "Schaltschrank Busgate Nord" }]);
  const multiple = async (vlan: string) =>
    writeWorkbook(
      [bus, { ...referenceSheet("AAA"), plants: [] }].map((entry, index) => {
        const rows = b5ControllerRows(entry).map((row) => [...row]);
        rows[10] = [null, "VLAN-ID", index ? vlan : "00078"];
        return { name: b5SheetName(entry.gaDevice), rows, controller: true };
      }),
    );
  const conflict = await previewOf(await multiple("79"));
  expect(conflict.blockers).toContainEqual(expect.stringContaining("widersprüchliche VLAN"));
  const same = await previewOf(await multiple("78"));
  expect(same.blockers).toEqual([]);
  expect(
    same.controllers.flatMap((c) => c.differences.filter((d) => d.field === "vlan")),
  ).toMatchObject([{ key: "AAA|vlan", file: "78", infralink: "77" }]);
});

test("FA-204, FA-708: eine parallele Umnummerierung darf keine ungeprüften B5-Namen erzeugen", async () => {
  const device = secondValve("AAA", "R02", 20, 2114);
  const file = await workbook([
    {
      ...referenceSheet("AAA"),
      deviceInstance: 1_500_228,
      plants: [{ code: 2114, name: "Besprechung", devices: [device] }],
    },
  ]);
  const preview = await previewOf(file);
  expect(preview.blockers).toEqual([]);
  const db = h.database.admin;
  const result = await db.query<{ id: string; control_cabinet_id: string }>(
    "select id,control_cabinet_id from plant where tenant_id=$1 and code=2114",
    [h.tenant],
  );
  const plant = result.rows[0];
  if (!plant) {
    throw new Error("Anlage 2114 fehlt");
  }
  const lock = await db.connect();
  try {
    await lock.query("begin");
    await lock.query("select id from control_cabinet where id=$1 for update", [
      plant.control_cabinet_id,
    ]);
    await lock.query("update plant set code=2116,version=version+1 where id=$1", [plant.id]);
    const request = h
      .upload(owner, `/projects/${project}/imports/b5?checksum=${preview.checksum}`, file)
      .field(
        "choices",
        JSON.stringify({ default: "infralink", fields: {}, versions: versionsOf(preview) }),
      );
    const response = await waitForConcurrentWrite(lock, request);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: "APPLY_FAILED",
      message: expect.stringContaining("Anlagenzuordnung"),
    });
    expect(await objectRow("B015_228_2116_AAA_R02Vtl20_AO01")).toBeUndefined();
    expect(await objectRow(device.name + "_AO01")).toBeUndefined();
  } finally {
    await lock.query("rollback");
    lock.release();
    await db.query("update plant set code=2114,version=version+1 where id=$1", [plant.id]);
  }
});

test("FA-204, PR-02, 6.2: nach einem IWS-Wechsel nur ausdrücklich bestätigte Zielnamen anlegen", async () => {
  const device = secondValve("AAA", "R02", 19);
  const input = await workbook([
    {
      ...referenceSheet("AAA"),
      deviceInstance: 1_500_228,
      plants: [{ code: 2112, name: "Raum Nord", devices: [device] }],
    },
  ]);
  const original = await previewOf(input);
  expect(original.blockers).toEqual([]);
  expect(original.devices.find((row) => row.name === device.name)?.differences).toEqual([]);

  const existing = secondValve("AAA", "R01", 1);
  const replacement = await workbook(
    secondCabinet([]).map((sheet) =>
      withObjects(sheet, (name, object) =>
        name === existing.name ? { ...object, unit: "%" } : object,
      ),
    ),
  );
  const earlier = await previewOf(replacement);
  const key = existing.name + "_AO01|unit";
  expect(earlier.devices.find((row) => row.name === existing.name)?.differences).toContainEqual(
    expect.objectContaining({ key, selectable: true, file: "%" }),
  );

  const group = buildingGroupSummarySchema
    .array()
    .parse((await h.call(owner, "get", "/building-groups")).body)
    .find((row) => row.number === 228);
  const code = iwsCodeSchema
    .array()
    .parse((await h.call(owner, "get", "/iws-codes")).body)
    .find((row) => row.letter === "B" && row.number === 16);
  if (!group || !code) {
    throw new Error("Gebäudegruppe 228 oder B16 fehlt");
  }
  expect(
    (
      await h.call(owner, "put", "/building-groups/" + group.id + "/iws-codes", {
        version: group.version,
        iwsCodeIds: [...group.iwsCodes.map((row) => row.id), code.id],
      })
    ).status,
  ).toBe(204);
  const result = await h.database.admin.query<{ id: string }>(
    "select id from control_cabinet where first_plant=1112 and tenant_id=$1",
    [h.tenant],
  );
  const path = "/cabinets/" + (result.rows[0]?.id ?? "");
  const cabinet = cabinetDetailSchema.parse((await h.call(owner, "get", path)).body);
  expect(
    (
      await h.call(owner, "patch", path, {
        version: cabinet.version,
        name: cabinet.name,
        roomNumber: cabinet.roomNumber,
        iwsCodeId: code.id,
        remark: cabinet.remark,
      })
    ).status,
  ).toBe(200);

  const stale = await applyChoices(owner, replacement, earlier, {
    default: "infralink",
    fields: { [key]: "file" },
  });
  expect(stale).toMatchObject({
    updated: 0,
    devices: 0,
    skipped: [
      { name: existing.name, reason: expect.stringContaining("seit der Vorschau geändert") },
    ],
  });
  expect((await objectRow("B016_228_2112_AAA_R01Vtl01_AO01"))?.unit).toBe("V");

  const target = "B016_228_2112_AAA_R02Vtl19_AO01";
  const choices = { default: "infralink", fields: {} } as const;
  expect(await applyChoices(owner, input, original, choices)).toMatchObject({
    devices: 0,
    skipped: [{ reason: expect.stringContaining("nicht bestätigt") }],
  });
  expect(await objectRow(target)).toBeUndefined();
  const next = await previewOf(input);
  expect(next.blockers).toEqual([]);
  const change = next.devices
    .find((row) => row.name === device.name)
    ?.differences.find((d) => d.field === "objectName");
  expect(change).toMatchObject({ file: device.name + "_AO01", infralink: target });
  if (!change) {
    throw new Error("Zielname fehlt");
  }
  expect(
    await applyChoices(owner, input, next, { ...choices, fields: { [change.key]: "infralink" } }),
  ).toMatchObject({ devices: 1, skipped: [] });
  expect(await objectRow(target)).toBeDefined();
  expect(await objectRow(device.name + "_AO01")).toBeUndefined();

  const again = await previewOf(input);
  const repeated = again.devices.find((row) => row.name === device.name);
  expect(repeated).toMatchObject({
    status: "different",
    note: expect.stringContaining("Zuordnung"),
  });
  expect(repeated?.differences.every((diff) => !diff.selectable && diff.field !== "object")).toBe(
    true,
  );
  expect(
    await applyChoices(owner, input, again, { ...choices, fields: { [change.key]: "infralink" } }),
  ).toMatchObject({ devices: 0, updated: 0 });
});

const controllerDescriptionsAndLocations = async () =>
  (
    await h.database.admin.query<{ description: string; location: string }>(
      "select description, location from sps_controller where letter='B' order by id",
    )
  ).rows;

test("PR-17 #243 · Vorlagenhinweise bleiben beim Abgleich auch mit Dateivorrang abgewählt", async () => {
  const body = await workbook([
    { ...controller, description: "(B-PAT) / Bez. Anlagendatenbank", location: "(B-PAT)" },
  ]);
  const report = await previewOf(body);
  const changed = report.controllers
    .find((c) => c.gaDevice === "BAA")
    ?.differences.filter((d) => d.field === "description" || d.field === "location");
  expect(changed).toMatchObject([
    { field: "description", selectable: false },
    { field: "location", selectable: false },
  ]);
  const before = await controllerDescriptionsAndLocations();
  expect(before.length).toBeGreaterThan(0);
  await applyChoices(owner, body, report, { default: "file", fields: {} });
  expect(await controllerDescriptionsAndLocations()).toEqual(before);
});

const configure = async (value: unknown) =>
  h.database.admin.query("update tenant set naming_scheme=$1 where id=$2", [
    JSON.stringify(value),
    h.tenant,
  ]);

test("FA-101 PR-01 T-03 #244 · Gleiche Namen und Zählung beim B5-Rundlauf ohne IWS-Segment", async () => {
  const scheme = {
    separator: "|",
    segments: ["buildingGroup", "plant", "gaDevice", "deviceTag", "object"],
  };

  const name = "269|2111|BAA|R03Vtl14";
  const device = secondValve("BAA", "R03", 14, 2111);
  const make = (unit: string) =>
    workbook([
      {
        ...controller,
        deviceName: "269|1111|BAA",
        cabinetNumber: "269_1111_00",
        iws: "B017",
        buildingGroup: 269,
        deviceInstance: 1_701_269,
        plants: [
          {
            code: 2111,
            name: "Raum",
            devices: [
              {
                ...device,
                name,
                objects: device.objects.map((o) => ({ ...o, objectName: name + "|AO01", unit })),
              },
            ],
          },
        ],
      },
    ]);
  const input = await make("V");
  await configure(scheme);
  try {
    const check = await previewOf(input);
    expect(check.blockers).toEqual([]);
    expect(check.b4.missingPlant).toBe(0);
    expect(check.objectCount).toBe(1);
    expect(
      await applyChoices(owner, input, check, { default: "infralink", fields: {} }),
    ).toMatchObject({ devices: 1, objects: 1, skipped: [] });
    const result = await h.database.admin.query<{ id: string }>(
      "select s.control_cabinet_id as id from sps_controller s where tenant_id=$1 and device_instance=1701269",
      [h.tenant],
    );
    const file = await exportCabinet(h, owner, result.rows[0]?.id ?? "");
    const sheets = await readSheetsStartingWith(file, "Projekt Controller");
    if (!sheets.ok) {
      throw Error(sheets.error.code);
    }
    const rows = sheets.value[0]?.rows ?? [];
    expect(rows[3]?.[columnIndex("C")]).toBe("269|1111|BAA");
    expect(rows.map((row) => row[1])).toEqual(expect.arrayContaining([name, name + "|AO01"]));
    const again = await previewOf(file);
    expect(again.blockers).toEqual([]);
    expect(again.objectCount).toBe(1);
    expect(again.devices).toMatchObject([{ name, status: "same" }]);
    const edit = await make("%");
    const checkEdit = await previewOf(edit);
    const target = name + "|AO01";
    expect(
      await applyChoices(owner, edit, checkEdit, {
        default: "infralink",
        fields: { [target + "|unit"]: "file" },
      }),
    ).toMatchObject({ updated: 1, skipped: [] });
    expect((await objectRow(target))?.unit).toBe("%");
  } finally {
    await configure(FZAG_NAMING_SCHEME);
  }
});

const mediaWorkbook = (suffix: string, deviceInstance: number, gaDevice = "AAA") =>
  workbook([
    {
      ...controller,
      gaDevice,
      deviceName: "B015_228_6500_" + gaDevice,
      cabinetNumber: "228_6500." + suffix,
      firstPlant: 6500,
      deviceInstance,
      plants: [{ code: 6500, name: "UV Mieter", devices: [secondValve(gaDevice, "R01", 1, 6500)] }],
    },
  ]);

test("PR-01 #244 · Beim Import kollidierende SPS eines anderen Medienschranks schon vor der Übernahme sperren", async () => {
  const source = await mediaWorkbook("01", 2_555_228);
  const report = await previewOf(source);
  expect(report.blockers).toEqual([]);
  await applyChoices(owner, source, report, { default: "infralink", fields: {} });
  const conflict = await mediaWorkbook("02", 2_556_228);
  const check = await previewOf(conflict);
  expect(check.blockers).toContainEqual(expect.stringMatching(/Device Name.*PR-01/));
  expect(check.blockers.join(" ")).not.toContain("6500.01");
  expect((await applyAs(owner, conflict)).body).toMatchObject({ code: "BLOCKED" });
  const second = await mediaWorkbook("02", 2_556_228, "BAA");
  const free = await previewOf(second);
  expect(free.blockers).toEqual([]);
  const applied = await applyChoices(owner, second, free, { default: "infralink", fields: {} });
  expect(applied).toMatchObject({ devices: 1, skipped: [] });
  const plants = await h.database.admin.query(
    "select c.suffix,count(*)::int as n from plant p join control_cabinet c on c.id=p.control_cabinet_id where p.tenant_id=$1 and p.code=6500 group by c.suffix order by c.suffix",
    [h.tenant],
  );
  expect(plants.rows).toEqual([
    { suffix: 1, n: 1 },
    { suffix: 2, n: 1 },
  ]);
});

test("PR-01 #244 · Einen bereits belegten Object Name ausserhalb des Schranks in der Vorschau erkennen", async () => {
  const device = secondValve("BAA", "R03", 77, 2111);
  const file = await workbook([
    { ...controller, plants: [{ code: 2111, name: "Raumautomation", devices: [device] }] },
  ]);
  const target = device.name + "_AO01";
  const admin = h.database.admin;
  const prior = (
    await admin.query<{ id: string; object_name: string }>(
      "select id,object_name from bacnet_object where tenant_id=$1 and object_name like 'B016_228_2112_%' limit 1",
      [h.tenant],
    )
  ).rows[0];
  if (!prior) {
    throw Error("Zweites Projektgerät fehlt");
  }
  await admin.query("update bacnet_object set object_name=$1 where id=$2", [target, prior.id]);
  try {
    const check = await previewOf(file);
    expect(check.blockers).toEqual([]);
    expect(check.devices.find((entry) => entry.name === device.name)?.note).toContain("PR-01");
    expect(check.issues).toContainEqual(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("PR-01") }),
    );
    expect(JSON.stringify(check)).not.toContain(prior.object_name);
    expect(JSON.stringify(check)).not.toContain(prior.id);
    expect(await applyChoices(owner, file, check, { default: "file", fields: {} })).toMatchObject({
      devices: 0,
      skipped: [{ name: device.name, reason: expect.stringContaining("PR-01") }],
    });
  } finally {
    await admin.query("update bacnet_object set object_name=$1 where id=$2", [
      prior.object_name,
      prior.id,
    ]);
  }
});
