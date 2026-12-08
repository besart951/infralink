import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import writeXlsxFile from "write-excel-file/node";
import { z } from "zod";
import { AppModule } from "../../src/app.module.ts";
import {
  b4RequestSchema,
  catalogContentSchema,
  catalogImportReportSchema,
  catalogVersionSchema,
  outdatedDeviceSchema,
  replacementSchema,
} from "../../src/catalog/catalog.schemas.ts";
import { readSettings } from "../../src/config/app-settings.ts";
import { configureApp, configureCors } from "../../src/http/configure-app.ts";
import type { Mail, Mailer } from "../../src/mail/mailer.ts";
import type { TestDatabase } from "../db/database.fixture.ts";
import { insertId, startTestDatabase } from "../db/database.fixture.ts";

/**
 * Kataloge am Referenzprojekt 228 1111 00 (Pflichtenheft 4.4, 6.3, T-05, T-09). Die Mastervorlage wird im Test
 * nachgebaut: gleicher Aufbau der fünf Blätter, Auszug der Vorlagen und Kombinationen.
 */

const WEB_ORIGIN = "http://localhost:5173";
const AUTH_URL = "http://localhost:3000";

class RecordingMailer implements Mailer {
  readonly sent: Array<Mail> = [];

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }

  lastLinkTo(email: string): string {
    const mail = this.sent.findLast((entry) => entry.to === email);
    const link = mail?.text.split("\n").find((line) => line.startsWith(AUTH_URL));
    if (link === undefined) {
      throw new Error(`Kein Anmeldelink an ${email}`);
    }
    const url = new URL(link);
    return `${url.pathname}${url.search}`;
  }
}

type Cells = Readonly<Record<string, string>>;

function row(cells: Cells): Array<string> {
  const result: Array<string> = [];
  for (const [letters, text] of Object.entries(cells)) {
    let index = 0;
    for (const letter of letters) {
      index = index * 26 + (letter.codePointAt(0) ?? 64) - 64;
    }
    result[index - 1] = text;
  }
  return Array.from(result, (cell) => cell ?? "");
}

/** Mehrstufige Zustandstexte sind in V2.2.3 bis 426 Zeichen lang. */
const LONG_STATES = Array.from({ length: 60 }, (_, index) => `Stufe ${index + 1}`).join("; ");

const PUMP = { H: "P", J: "Anlageteil", K: "Pumpe", N: "Aaa", O: "Pue", P: "NN" };

function definition(extended: boolean): Array<Array<string>> {
  return [
    row({ B: "BACnet Object Name", C: "Description", AL: "Adresse", AT: "Bemerkungen" }),
    row({ ...PUMP }),
    row({ ...PUMP, D: LONG_STATES, E: "98", S: "Freigabe", AL: "BO01", AP: "1", AR: "1" }),
    row({ ...PUMP, D: "Ausgeloest; Normal", E: "98", S: "Sicherungsautomat", AL: "BI01", AR: "1" }),
    ...(extended
      ? [row({ ...PUMP, D: "Ausgeloest; Normal", E: "98", S: "Motorschutz", AL: "BI02", AR: "1" })]
      : []),
    row({ H: "P", J: "Anlageteil", K: "Temperatur", N: "Aaa", O: "Tem", P: "NN" }),
    row({
      H: "P",
      J: "Anlageteil",
      K: "Temperatur",
      N: "Aaa",
      O: "Tem",
      P: "NN",
      S: "Istwert",
      AL: "AI01",
      AS: "1",
      AT: "°C",
    }),
    row({ H: "P", J: "Anlage", K: "Allgemein", N: "Anl", O: "Alg", P: "NN" }),
    row({
      H: "P",
      J: "Anlage",
      K: "Allgemein",
      N: "Anl",
      O: "Alg",
      P: "NN",
      S: "Sammelstoerung",
      AL: "BI10",
      AR: "1",
    }),
  ];
}

function sheet(name: string, data: Array<Array<string>>) {
  return { sheet: name, data };
}

async function master(options: {
  readonly extended: boolean;
  readonly withAnlAlg: boolean;
}): Promise<Buffer> {
  return writeXlsxFile([
    sheet("Definition AT Funktionen", definition(options.extended)),
    sheet("Beilage B2 | Zustandtexte", [
      row({ B: "Ref. Nummer" }),
      row({ B: "1001", C: "Aus", D: "Aktiv" }),
    ]),
    sheet("Beilage B3 | Meldeklassen", [
      row({ C: "NC" }),
      row({ B: "Störungen Prio. 2", C: "98", E: "Störungen Prio. 2" }),
    ]),
    sheet("Beilage B4 | Bezeichnung", [
      row({ B: "Abk. (19-21)", E: "Abk. (22-24)" }),
      row({ B: "Aaa", C: "Anlageteil", E: "Pue", F: "Pumpe" }),
      row({ B: "Anl", C: "Anlage", E: "Sol", F: "Solarmodul" }),
    ]),
    sheet("Abgleich_Hierarchie B4", [
      row({ B: "1111-1399", D: "Klima- und Lueftungsanlagen" }),
      row({ B: "1111", C: "Aaa", F: "Pue" }),
      row({ B: "4211-4299", D: "Sanitaeranlagen" }),
      row({ B: "4211", C: "Aaa", F: "Pue" }),
      ...(options.withAnlAlg ? [row({ B: "4211", C: "Anl", F: "Alg" })] : []),
    ]),
  ]).toBuffer();
}

let database: TestDatabase;
let app: INestApplication;
const mailer = new RecordingMailer();
let owner: TestAgent;
let planner: TestAgent;
let tenant: string;

async function member(type: "owner" | "planner", email: string): Promise<string> {
  const admin = database.admin;
  const company = await insertId(
    admin,
    "insert into company (tenant_id, name, type) values ($1, $2, $3)",
    [tenant, `Firma ${email}`, type],
  );
  const user = await insertId(
    admin,
    "insert into auth_user (name, email, email_verified) values ($1, $2, true)",
    [email, email],
  );
  await admin.query(
    "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, $4, false)",
    [tenant, user, company, email],
  );
  return user;
}

async function signIn(email: string): Promise<TestAgent> {
  const agent = request.agent(app.getHttpServer());
  await agent
    .post("/api/auth/sign-in/magic-link")
    .set("Origin", WEB_ORIGIN)
    .send({ email, callbackURL: WEB_ORIGIN });
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
  expect((await agent.get(mailer.lastLinkTo(email))).status).toBe(302);
  return agent;
}

function upload(agent: TestAgent, path: string, file: Buffer, label?: string): request.Test {
  const pending = agent.post(path).set("X-Tenant-Id", tenant).attach("file", file, "master.xlsm");
  return label === undefined ? pending : pending.field("label", label);
}

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

function call(
  agent: TestAgent,
  verb: "get" | "post" | "put" | "delete",
  path: string,
  body?: { readonly [key: string]: Json },
): request.Test {
  const pending = agent[verb](path).set("X-Tenant-Id", tenant);
  return body === undefined ? pending : pending.send(body);
}

async function importAndPublish(
  label: string,
  options: { readonly extended: boolean; readonly withAnlAlg: boolean },
) {
  const report = catalogImportReportSchema.parse(
    (await upload(owner, "/catalog-imports", await master(options), label)).body,
  );
  const draft = report.version;
  if (draft === null) {
    throw new Error("kein Entwurf");
  }
  const published = await call(owner, "post", `/catalog-versions/${draft.id}/publish`, {
    version: draft.version,
  });
  expect(published.status).toBe(200);
  return { report, version: catalogVersionSchema.parse(published.body) };
}

beforeAll(async () => {
  database = await startTestDatabase();
  tenant = database.tenantA;
  await member("owner", "mte@fzag.example");
  await member("planner", "planer@planer.example");
  const settings = readSettings({
    DATABASE_URL: database.appUrl,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: AUTH_URL,
    WEB_ORIGIN,
  });
  app = await NestFactory.create(AppModule.register({ settings, mailer }), {
    logger: false,
    bodyParser: false,
    abortOnError: false,
  });
  configureApp(app);
  configureCors(app, WEB_ORIGIN);
  await app.init();
  owner = await signIn("mte@fzag.example");
  planner = await signIn("planer@planer.example");
}, 120_000);

afterAll(async () => {
  await app.close();
  await database.stop();
});

const ids = { b015: "", master: "", device: "", plantGroup: "" };

describe("Katalogversionen und Import (FA-402, FA-403, Pflichtenheft 6.3)", () => {
  test("Vorschau speichert nichts; Planer darf nicht importieren", async () => {
    const file = await master({ extended: false, withAnlAlg: true });
    expect((await upload(planner, "/catalog-imports/preview", file)).status).toBe(403);
    const report = catalogImportReportSchema.parse(
      (await upload(owner, "/catalog-imports/preview", file)).body,
    );
    expect(report.counts).toMatchObject({ templates: 3, combinations: 3, plantCodeRanges: 2 });
    expect(report.templates.added).toEqual(["AaaPueNN", "AaaTemNN", "AnlAlgNN"]);
    expect(report.version).toBeNull();
    expect((await call(owner, "get", "/catalog-versions")).body).toEqual([]);
  });

  test("Stand B015 und Master V2.2.3: ältere und aktuelle Version; veröffentlichte unveränderlich (FA-402, FA-403)", async () => {
    const first = await importAndPublish("Stand Projekt B015", {
      extended: false,
      withAnlAlg: true,
    });
    ids.b015 = first.version.id;
    const second = await importAndPublish("Master V2.2.3", { extended: true, withAnlAlg: true });
    ids.master = second.version.id;
    expect(second.report.templates.changed.map((entry) => [entry.pattern, entry.changes])).toEqual([
      ["AaaPueNN", [{ kind: "added", address: "BI02", fields: [] }]],
    ]);
    const versions = z
      .array(catalogVersionSchema)
      .parse((await call(owner, "get", "/catalog-versions")).body);
    expect(versions.map((entry) => [entry.label, entry.status])).toEqual([
      ["Master V2.2.3", "published"],
      ["Stand Projekt B015", "published"],
    ]);
    const current = catalogContentSchema.parse((await call(planner, "get", "/catalog")).body);
    const pump = current.templates.find((template) => template.pattern === "AaaPueNN");
    expect(pump).toMatchObject({ version: 2, category: "Pumpe", title: "Anlageteil Pumpe" });
    expect(current.templates.find((template) => template.pattern === "AaaTemNN")).toMatchObject({
      version: 1,
      objects: [{ unit: "°C" }],
    });
    const locked = await call(owner, "put", `/catalog-versions/${ids.master}/templates/AaaPueNN`, {
      title: "Geändert",
      category: "Pumpe",
      objects: [],
    });
    expect(locked.body).toMatchObject({ code: "PUBLISHED" });
  });

  test("Entwurf: Vorlage bearbeiten, nur Bauherr veröffentlicht (FA-401, FA-403)", async () => {
    expect((await call(planner, "post", "/catalog-versions", { label: "Versuch" })).status).toBe(
      403,
    );
    const draft = catalogVersionSchema.parse(
      (await call(owner, "post", "/catalog-versions", { label: "Master V2.2.4" })).body,
    );
    const saved = await call(owner, "put", `/catalog-versions/${draft.id}/templates/AaaTemNN`, {
      title: "Anlageteil Temperatur",
      category: "Temperatur",
      objects: [
        {
          type: "AI",
          address: 1,
          textFix: "Istwert",
          hwPoints: { AI: 1 },
          unit: "°C",
          gmsVisible: true,
          optional: false,
          responsibility: "P",
        },
        {
          type: "AV",
          address: 1,
          textFix: "Istwert kommunikativ",
          hwPoints: {},
          unit: "°C",
          gmsVisible: true,
          optional: true,
          responsibility: "P",
        },
      ],
    });
    expect(saved.status).toBe(200);
    expect(
      (
        await call(planner, "post", `/catalog-versions/${draft.id}/publish`, {
          version: draft.version,
        })
      ).status,
    ).toBe(403);
    expect((await call(owner, "delete", `/catalog-versions/${draft.id}`)).status).toBe(204);
  });
});

describe("Verwendung im Projekt (FA-404, FA-405, T-09)", () => {
  test("Gerät aus älterer Vorlagenversion ist veraltet und zeigt den Unterschied (T-09)", async () => {
    const admin = database.admin;
    const group = await insertId(
      admin,
      "insert into building_group (tenant_id, number, name) values ($1, 228, 'Busgate Süd')",
      [tenant],
    );
    const cabinet = await insertId(
      admin,
      "insert into control_cabinet (tenant_id, building_group_id, first_plant, name) values ($1, $2, 4211, 'Sanitär')",
      [tenant, group],
    );
    const plant = await insertId(
      admin,
      "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 4211, 'Sanitär')",
      [tenant, group, cabinet],
    );
    const controller = await insertId(
      admin,
      "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'A', 1500228)",
      [tenant, cabinet],
    );
    await admin.query(
      "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
      [tenant, controller, plant, cabinet],
    );
    ids.device = await insertId(
      admin,
      `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position, catalog_version_id, template_pattern, template_version)
       values ($1, $2, $3, 'Aaa', 'Pue', 1, $4, 'AaaPueNN', 1)`,
      [tenant, controller, plant, ids.b015],
    );
    await admin.query(
      `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position, catalog_version_id, template_pattern, template_version)
       values ($1, $2, $3, 'Anl', 'Alg', 1, $4, 'AnlAlgNN', 1)`,
      [tenant, controller, plant, ids.master],
    );
    const outdated = z
      .array(outdatedDeviceSchema)
      .parse((await call(owner, "get", "/catalog/outdated")).body);
    expect(outdated).toMatchObject([
      {
        fieldDeviceId: ids.device,
        deviceName: "228 4211 · AAA · AaaPue01",
        templateVersion: 1,
        latestVersion: 2,
        changes: [{ kind: "added", address: "BI02" }],
      },
    ]);
    // Nichts ändert sich ohne Übernahme.
    const { rows } = await admin.query<{ template_version: number }>(
      "select template_version from field_device where id = $1",
      [ids.device],
    );
    expect(rows[0]?.template_version).toBe(1);
    // Planer ohne Projekt sieht keine fremden Geräte.
    expect((await call(planner, "get", "/catalog/outdated")).body).toEqual([]);
  });

  test("auslaufende Kombination: Gerät steht in «Ersatz nötig» (FA-404, PR-07)", async () => {
    const third = await importAndPublish("Master V2.2.5", { extended: true, withAnlAlg: false });
    expect(third.report.combinations.retiring).toEqual([
      { from: 4211, to: 4299, systemPart: "Anl", apparatus: "Alg" },
    ]);
    const current = catalogContentSchema.parse((await call(owner, "get", "/catalog")).body);
    expect(current.combinations.find((entry) => entry.apparatus === "Alg")?.status).toBe(
      "retiring",
    );
    const replacements = z
      .array(replacementSchema)
      .parse((await call(owner, "get", "/catalog/replacements")).body);
    expect(replacements.map((entry) => entry.deviceName)).toEqual(["228 4211 · AAA · AnlAlg01"]);
  });
});

describe("B4-Antrag (FA-406, FA-407, T-05)", () => {
  test("Anl + Sol in 4211 fehlt: Antrag, Freigabe erzeugt neue veröffentlichte Version", async () => {
    const before = catalogContentSchema.parse((await call(owner, "get", "/catalog")).body);
    expect(
      before.combinations.some((entry) => entry.systemPart === "Anl" && entry.apparatus === "Sol"),
    ).toBe(false);
    const created = await call(planner, "post", "/b4-requests", {
      plantCode: 4211,
      systemPart: "Anl",
      apparatus: "Sol",
      reason: "Solarmodul für die Warmwasseraufbereitung",
    });
    expect(created.status).toBe(201);
    const requestRow = b4RequestSchema.parse(created.body);
    const duplicate = await call(planner, "post", "/b4-requests", {
      plantCode: 4211,
      systemPart: "Aaa",
      apparatus: "Pue",
      reason: "Gibt es schon",
    });
    expect(duplicate.body).toMatchObject({ code: "COMBINATION_EXISTS" });
    expect(
      (
        await call(planner, "post", `/b4-requests/${requestRow.id}/decision`, {
          approve: true,
          version: 1,
        })
      ).status,
    ).toBe(403);
    const decided = b4RequestSchema.parse(
      (
        await call(owner, "post", `/b4-requests/${requestRow.id}/decision`, {
          approve: true,
          note: "ok",
          version: requestRow.version,
        })
      ).body,
    );
    expect(decided).toMatchObject({ status: "approved" });
    const after = catalogContentSchema.parse((await call(owner, "get", "/catalog")).body);
    expect(after.version.id).toBe(decided.catalogVersionId);
    expect(
      after.combinations.find((entry) => entry.systemPart === "Anl" && entry.apparatus === "Sol"),
    ).toMatchObject({
      from: 4211,
      to: 4299,
      status: "active",
    });
    // Vorlagen bleiben in ihrer Version; nur B4 ist neu.
    expect(after.templates.find((template) => template.pattern === "AaaPueNN")?.version).toBe(2);
    const again = await call(owner, "post", `/b4-requests/${requestRow.id}/decision`, {
      approve: false,
      version: decided.version,
    });
    expect(again.body).toMatchObject({ code: "DECIDED" });
  });

  test("Projekt bindet sich an eine veröffentlichte Version (Issue #48)", async () => {
    const project = await insertId(
      database.admin,
      "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate', '2026-01-01', '2026-12-31')",
      [tenant],
    );
    expect(
      (
        await call(owner, "put", `/projects/${project}/catalog-version`, {
          catalogVersionId: ids.b015,
          version: 1,
        })
      ).status,
    ).toBe(204);
    const { rows } = await database.admin.query<{ catalog_version_id: string }>(
      "select catalog_version_id from project where id = $1",
      [project],
    );
    expect(rows[0]?.catalog_version_id).toBe(ids.b015);
  });
});
