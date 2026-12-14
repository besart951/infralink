import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import writeXlsxFile from "write-excel-file/node";
import { AppModule } from "../../src/app.module.ts";
import { readSettings } from "../../src/config/app-settings.ts";
import { configureApp, configureCors } from "../../src/http/configure-app.ts";
import { importReportSchema } from "../../src/imports/imports.schemas.ts";
import type { Mail, Mailer } from "../../src/mail/mailer.ts";
import type { TestDatabase } from "../db/database.fixture.ts";
import { insertId, startTestDatabase } from "../db/database.fixture.ts";

/**
 * Import der Anlagedatenbank (FA-202, T-01, Pflichtenheft 6.1). Testdaten: Referenzprojekt 228 1111 00 mit
 * anonymisierten Bezeichnungen, dazu die Sonderfälle «xxx 0000 00» und «Pseudo SK».
 */

const WEB_ORIGIN = "http://localhost:5173";
const AUTH_URL = "http://localhost:3000";
const HEADER = [
  "IWS",
  "Schaltschrank_Nr",
  "Schaltschrankbezeichnung",
  "R_Nr_S",
  "Anlage_Nr",
  "Anlagebezeichnung",
  "R_Nr_AN",
  "Anlageteil",
  "Bemerkung",
  "Bemerkung_AN",
  "HWDP_SK",
];
/** Anlagen von 228 1111 00 laut T-01: 18 Anlagen von 1111 bis 5712. */
const REFERENCE_PLANTS = [
  1111, 1116, 1811, 2111, 2112, 2113, 3611, 3612, 3613, 3614, 4211, 4212, 4511, 4512, 5411, 5412,
  5711, 5712,
];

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

let database: TestDatabase;
let app: INestApplication;
const mailer = new RecordingMailer();
let owner: TestAgent;
let planner: TestAgent;

type Cells = ReadonlyArray<string | number>;

function row(values: Partial<Record<(typeof HEADER)[number], string | number>>): Cells {
  return HEADER.map((column) => values[column] ?? "");
}

async function workbook(rows: ReadonlyArray<Cells>, sheet = "Anlagen aktiv"): Promise<Buffer> {
  return writeXlsxFile(
    [["Anlagedatenbank SK und Anlagen"], HEADER, ...rows].map((cells) => [...cells]),
    {
      sheet,
    },
  ).toBuffer();
}

function referenceRows(name: (code: number) => string): ReadonlyArray<Cells> {
  return [
    ...REFERENCE_PLANTS.map((code, index) =>
      row({
        IWS: "B15",
        Schaltschrank_Nr: "228 1111 00",
        Schaltschrankbezeichnung: "Klimazentrale",
        R_Nr_S: "1-125",
        // Excel liefert Nummern teils als Zahl.
        Anlage_Nr: index % 2 === 0 ? `228 ${code}` : Number(`228${code}`),
        Anlagebezeichnung: name(code),
        R_Nr_AN: "1-125",
        HWDP_SK: index === 0 ? 120 : "",
      }),
    ),
    row({
      IWS: "B15",
      Schaltschrank_Nr: "228 0000 00",
      Schaltschrankbezeichnung: "Kein Elektroschema im Archiv FZAG",
    }),
    row({
      IWS: "B15",
      Schaltschrank_Nr: "228 4611 00",
      Schaltschrankbezeichnung: "Pseudo SK Aussenbeleuchtung",
      Anlage_Nr: "228 4611",
      Anlagebezeichnung: "Aussenbeleuchtung",
    }),
    row({ IWS: "A20", Schaltschrank_Nr: "131 1111 00", Anlage_Nr: "131 1111" }),
    row({ IWS: "A20", Schaltschrank_Nr: "SK ohne Nummer", Anlage_Nr: "131 1112" }),
  ];
}

async function upload(agent: TestAgent, path: string, file: Buffer): Promise<request.Response> {
  return agent
    .post(path)
    .set("X-Tenant-Id", database.tenantA)
    .attach("file", file, "anlagedatenbank.xlsx");
}

async function member(type: "owner" | "planner", email: string): Promise<void> {
  const admin = database.admin;
  const company = await insertId(
    admin,
    "insert into company (tenant_id, name, type) values ($1, $2, $3)",
    [database.tenantA, `Firma ${email}`, type],
  );
  const user = await insertId(
    admin,
    "insert into auth_user (name, email, email_verified) values ($1, $2, true)",
    [email, email],
  );
  await admin.query(
    "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, $4, false)",
    [database.tenantA, user, company, email],
  );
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

async function referencePlants() {
  const result = await database.admin.query<{
    id: string;
    code: number;
    name: string;
    room_number: string | null;
    version: number;
    control_cabinet_id: string;
  }>(
    `select p.id, p.code, p.name, p.room_number, p.version, p.control_cabinet_id
         from plant p join control_cabinet c on c.id = p.control_cabinet_id
         join building_group g on g.id = c.building_group_id
         where c.tenant_id = $1 and g.number = 228 and c.first_plant = 1111 and c.suffix = 0 order by p.code`,
    [database.tenantA],
  );
  return result.rows;
}

beforeAll(async () => {
  database = await startTestDatabase();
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

describe("Import der Anlagedatenbank (FA-202, Pflichtenheft 6.1)", () => {
  test("nur der Bauherr importiert; falsches Blatt und Nicht-Excel werden gemeldet", async () => {
    const file = await workbook(referenceRows((code) => `Anlage ${code}`));
    expect((await upload(planner, "/imports/plant-database/preview", file)).status).toBe(403);
    const wrongSheet = await upload(
      owner,
      "/imports/plant-database/preview",
      await workbook([], "Tabelle1"),
    );
    expect(wrongSheet.body).toMatchObject({ code: "SHEET_MISSING" });
    const notExcel = await upload(
      owner,
      "/imports/plant-database/preview",
      Buffer.from("IWS;Schaltschrank_Nr"),
    );
    expect(notExcel.body).toMatchObject({ code: "NOT_A_WORKBOOK" });
    const missing = await owner
      .post("/imports/plant-database/preview")
      .set("X-Tenant-Id", database.tenantA)
      .field("note", "ohne Datei");
    expect(missing.body).toMatchObject({ code: "FILE_REQUIRED" });
  });

  test("Vorschau schreibt nichts und zeigt neu, markiert und fehlerhaft", async () => {
    const file = await workbook(referenceRows((code) => `Anlage ${code}`));
    const response = await upload(owner, "/imports/plant-database/preview", file);
    expect(response.status).toBe(200);
    const report = importReportSchema.parse(response.body);
    expect(report.applied).toBe(false);
    expect(report.summary).toMatchObject({
      buildingGroups: 2,
      iwsCodes: 2,
      cabinets: { create: 4, update: 0, unchanged: 0 },
      plants: { create: 20, update: 0, unchanged: 0, conflict: 0 },
      marked: 1,
      errors: 1,
    });
    expect(report.errors).toEqual([
      { row: 24, message: "Schaltschrank-Nr. «SK ohne Nummer» ist nicht lesbar" },
    ]);
    const { rows } = await database.admin.query("select id from control_cabinet");
    expect(rows).toHaveLength(0);
  });

  test("Übernahme: 228 1111 00 mit 18 Anlagen und Raum 1-125, B15 an 228, alles bestätigt (T-01)", async () => {
    const file = await workbook(referenceRows((code) => `Anlage ${code}`));
    const report = importReportSchema.parse(
      (await upload(owner, "/imports/plant-database", file)).body,
    );
    expect(report.applied).toBe(true);
    const cabinet = await database.admin.query<{
      id: string;
      room_number: string;
      number_status: string;
      import_remark: string | null;
      iws: string;
    }>(
      `select c.id, c.room_number, c.number_status, c.import_remark, i.letter || i.number as iws
       from control_cabinet c join building_group g on g.id = c.building_group_id
       join iws_code i on i.id = c.iws_code_id
       where g.number = 228 and c.first_plant = 1111`,
    );
    expect(cabinet.rows[0]).toMatchObject({
      room_number: "1-125",
      number_status: "confirmed",
      import_remark: "HWDP_SK: 120",
      iws: "B15",
    });
    const plants = await database.admin.query<{ code: number }>(
      "select code from plant where control_cabinet_id = $1 order by code",
      [cabinet.rows[0]?.id],
    );
    expect(plants.rows.map((plant) => plant.code)).toEqual(REFERENCE_PLANTS);
    const link = await database.admin.query(
      `select g.number from building_group_iws_code l
       join building_group g on g.id = l.building_group_id
       join iws_code i on i.id = l.iws_code_id
       where l.tenant_id = $1 and g.number = 228 and i.letter = 'B' and i.number = 15`,
      [database.tenantA],
    );
    expect(link.rows).toHaveLength(1);
    const special = await database.admin.query<{ first_plant: number; import_issue: string }>(
      "select first_plant, import_issue from control_cabinet where import_issue is not null order by first_plant",
    );
    expect(special.rows).toEqual([{ first_plant: 4611, import_issue: "Pseudo SK" }]);
    // «xxx 0000 00» ist ein regulärer Sonderschrank (Nummerierungskatalog 3.1, geklärt am 8.12.2026).
    const noSchema = await database.admin.query<{ count: string }>(
      "select count(*) from control_cabinet where first_plant = 0 and import_issue is null",
    );
    expect(Number(noSchema.rows[0]?.count)).toBe(1);
    const events = await database.admin.query<{ count: string }>(
      "select count(*) from domain_event where operation = 'bulk-update' and entity = 'control_cabinet'",
    );
    expect(Number(events.rows[0]?.count)).toBe(1);
  });

  test("erneuter Import gleicht ab: geänderte Bezeichnung, provisorische Nummer bestätigt, Fehlendes gemeldet", async () => {
    await database.admin.query("update plant set number_status = 'provisional' where code = 2111");
    const rows = referenceRows((code) =>
      code === 1116 ? "Abluft Gepäcksortierung" : `Anlage ${code}`,
    ).filter((cells) => cells[1] !== "131 1111 00");
    const report = importReportSchema.parse(
      (await upload(owner, "/imports/plant-database", await workbook(rows))).body,
    );
    expect(report.summary).toMatchObject({
      buildingGroups: 0,
      cabinets: { create: 0, update: 0, unchanged: 3 },
      plants: { create: 0, update: 2, unchanged: 17 },
    });
    expect(report.plants.map((plant) => [plant.number, plant.changes])).toEqual([
      ["228 1116", ["name"]],
      ["228 2111", ["numberStatus"]],
    ]);
    expect(report.missing).toEqual([
      { kind: "cabinet", label: "131 1111 00" },
      { kind: "plant", label: "131 1111" },
    ]);
    // Fehlendes wird nicht gelöscht.
    const kept = await database.admin.query(
      "select id from control_cabinet where first_plant = 1111",
    );
    expect(kept.rows).toHaveLength(2);
  });

  test("eigene Bemerkung bleibt, die Bemerkung der Anlagedatenbank steht getrennt (geklärt am 8.12.2026)", async () => {
    await database.admin.query(
      "update control_cabinet set remark = 'Eigene Notiz MTE' where first_plant = 1111 and import_remark is not null",
    );
    const rows = referenceRows((code) => `Anlage ${code}`);
    await upload(owner, "/imports/plant-database", await workbook(rows));
    const { rows: cabinets } = await database.admin.query<{
      remark: string;
      import_remark: string;
    }>(
      "select remark, import_remark from control_cabinet where first_plant = 1111 and import_remark is not null",
    );
    expect(cabinets[0]).toEqual({ remark: "Eigene Notiz MTE", import_remark: "HWDP_SK: 120" });
  });

  test("dieselbe Anlage unter zwei Schaltschränken: Fehler mit Zeile, Übernahme ohne 500", async () => {
    const rows = [
      ...referenceRows((code) => `Anlage ${code}`),
      row({ IWS: "B15", Schaltschrank_Nr: "228 3711 00", Anlage_Nr: "228 3711" }),
      row({ IWS: "B15", Schaltschrank_Nr: "228 3811 00", Anlage_Nr: "228 3711" }),
    ];
    const response = await upload(owner, "/imports/plant-database", await workbook(rows));
    expect(response.status).toBe(200);
    const report = importReportSchema.parse(response.body);
    expect(report.errors.map((entry) => entry.message)).toContain(
      "Anlage 228 3711 steht schon unter Schaltschrank 228 3711 00 (Zeile wird nicht übernommen)",
    );
  });

  test("T-01, FA-202: Wiederholung und Schrankkonflikt erhalten die 18 Anlagen", async () => {
    const path = "/imports/plant-database";
    const cabinet = HEADER.indexOf("Schaltschrank_Nr");
    const plant = HEADER.indexOf("Anlage_Nr");
    const source = referenceRows((code) => `Anlage ${code}`).filter(
      (cells) => cells[cabinet] === "228 1111 00" || cells[cabinet] === "228 4611 00",
    );
    const file = await workbook(source);
    expect((await upload(owner, path, file)).status).toBe(200);
    const initial = await referencePlants();
    expect(initial.map((entry) => entry.code)).toEqual(REFERENCE_PLANTS);
    expect(initial.every((entry) => entry.room_number === "1-125")).toBe(true);
    const response = await upload(owner, path, file);
    expect(response.status).toBe(200);
    const repeat = importReportSchema.parse(response.body);
    expect(repeat.applied).toBe(true);
    expect(repeat.summary).toMatchObject({
      errors: 0,
      cabinets: { create: 0, update: 0, unchanged: 2 },
      plants: { create: 0, update: 0, unchanged: 19, conflict: 0 },
    });
    expect(await referencePlants()).toEqual(initial);

    // Eine bereits vorhandene Anlage wird in der neuen Datei einem anderen Schrank zugeordnet.
    const moved = await workbook(
      source.map((cells) =>
        String(cells[plant]).replaceAll(" ", "") === "2282111"
          ? row({
              IWS: "B15",
              Schaltschrank_Nr: "228 4611 00",
              Schaltschrankbezeichnung: "Pseudo SK Aussenbeleuchtung",
              Anlage_Nr: "228 2111",
              Anlagebezeichnung: "Konflikt",
              R_Nr_AN: "9-999",
            })
          : cells,
      ),
    );
    for (const endpoint of [path + "/preview", path]) {
      const conflict = await upload(owner, endpoint, moved);
      expect(conflict.status).toBe(200);
      const report = importReportSchema.parse(conflict.body);
      expect(report.applied).toBe(endpoint === path);
      expect(report.summary.plants.conflict).toBe(1);
      expect(report.errors).toEqual([
        { row: 6, message: "Anlage 228 2111 liegt in InfraLink unter Schaltschrank 228 1111 00" },
      ]);
      expect(await referencePlants()).toEqual(initial);
    }
  });
});
