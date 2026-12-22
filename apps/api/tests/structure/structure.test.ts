import { FZAG_NAMING_SCHEME } from "@infralink/domain";
import "reflect-metadata";
import { waitForConcurrentWrite } from "../support/concurrent-write.ts";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import { AppModule } from "../../src/app.module.ts";
import { readSettings } from "../../src/config/app-settings.ts";
import { configureApp, configureCors } from "../../src/http/configure-app.ts";
import type { Mail, Mailer } from "../../src/mail/mailer.ts";
import {
  buildingGroupSchema,
  buildingGroupSummarySchema,
  cabinetDetailSchema,
  explorerSearchSchema,
  cabinetSchema,
  cabinetSummarySchema,
  iwsCodeSchema,
  plantSchema,
  projectSchema,
  roomSchema,
  savedControllerSchema,
  suggestionSchema,
} from "../../src/structure/structure.schemas.ts";
import type { TestDatabase } from "../db/database.fixture.ts";
import { insertId, startTestDatabase } from "../db/database.fixture.ts";

/**
 * Struktur und Projekte am Referenzprojekt 228 1111 00 (Pflichtenheft Kapitel 8, T-01): IWS B15,
 * Gebäudegruppe 228, Schaltschrank 1111 00 mit Raum 1-125, Controller A–C.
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

let database: TestDatabase;
let app: INestApplication;
const mailer = new RecordingMailer();
let tenant: string;
let owner: TestAgent;
let planner: TestAgent;
let contractor: TestAgent;
let plannerId: string;
let contractorId: string;

async function signIn(email: string): Promise<TestAgent> {
  const agent = request.agent(app.getHttpServer());
  const requested = await agent
    .post("/api/auth/sign-in/magic-link")
    .set("Origin", WEB_ORIGIN)
    .send({ email, callbackURL: WEB_ORIGIN });
  expect(requested.status).toBe(200);
  await sleep(20);
  expect((await agent.get(mailer.lastLinkTo(email))).status).toBe(302);
  return agent;
}

async function member(
  companyType: "owner" | "planner" | "contractor",
  email: string,
): Promise<string> {
  const admin = database.admin;
  const company = await insertId(
    admin,
    "insert into company (tenant_id, name, type) values ($1, $2, $3)",
    [tenant, `Firma ${email}`, companyType],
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

type Verb = "get" | "post" | "patch" | "put" | "delete";

/** JSON-Anfragekörper; die API prüft ihn selbst mit Zod. */
type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };
type Body = { readonly [key: string]: Json };

function call(agent: TestAgent, verb: Verb, path: string, body?: Body): request.Test {
  const pending = agent[verb](path).set("X-Tenant-Id", tenant);
  return body === undefined ? pending : pending.send(body);
}

beforeAll(async () => {
  database = await startTestDatabase();
  tenant = database.tenantA;
  await member("owner", "mte@fzag.example");
  plannerId = await member("planner", "planer@planer.example");
  contractorId = await member("contractor", "unternehmer@unternehmer.example");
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
  contractor = await signIn("unternehmer@unternehmer.example");
}, 120_000);

afterAll(async () => {
  await app.close();
  await database.stop();
});

const searchPath = (q: string, projectId?: string) =>
  "/structure/search?q=" + encodeURIComponent(q) + (projectId ? "&projectId=" + projectId : "");

const ids = {
  iws: "",
  group: "",
  cabinet: "",
  otherCabinet: "",
  plant1111: "",
  plant2111: "",
  controllerA: "",
  controllerC: "",
  project: "",
  pastProject: "",
};

describe("Gebäudegruppen und IWS-Codes (FA-201)", () => {
  test("Bauherr legt B15 und 228 an und ordnet sie zu", async () => {
    const iws = await call(owner, "post", "/iws-codes", { letter: "B", number: 15 });
    expect(iws.status).toBe(201);
    ids.iws = iwsCodeSchema.parse(iws.body).id;
    const group = await call(owner, "post", "/building-groups", {
      number: 228,
      name: "Busgate Süd",
    });
    expect(group.status).toBe(201);
    ids.group = buildingGroupSchema.parse(group.body).id;
    const linked = await call(owner, "put", `/building-groups/${ids.group}/iws-codes`, {
      version: buildingGroupSchema.parse(group.body).version,
      iwsCodeIds: [ids.iws],
    });
    expect(linked.status).toBe(204);
    const list = z
      .array(buildingGroupSummarySchema)
      .parse((await call(owner, "get", "/building-groups")).body);
    expect(list).toMatchObject([{ number: 228, iwsCodes: [{ letter: "B", number: 15 }] }]);
  });

  test("Planer darf keine Stammdaten anlegen; doppelte Gruppe ist ein Konflikt", async () => {
    expect((await call(planner, "post", "/iws-codes", { letter: "A", number: 20 })).status).toBe(
      403,
    );
    const duplicate = await call(owner, "post", "/building-groups", { number: 228, name: "X" });
    expect(duplicate.status).toBe(409);
  });
});

describe("Schaltschränke und Anlagen (FA-203, FA-204, PR-08)", () => {
  test("FA-203 #240: 228 1111 00 entsteht mit erster Anlage 1111 ohne impliziten Standort", async () => {
    const created = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
      kind: "standard",
      firstPlant: 1111,
      name: "Klimazentrale",
      roomNumber: "1-125",
      iwsCodeId: ids.iws,
    });
    expect(created.status).toBe(201);
    const cabinet = cabinetSchema.parse(created.body);
    expect(cabinet).toMatchObject({ number: "228 1111 00", numberStatus: "provisional" });
    ids.cabinet = cabinet.id;
    const detail = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${ids.cabinet}`)).body,
    );
    const first = detail.plants.find((plant) => plant.code === 1111);
    expect(detail.roomNumber).toBe("1-125");
    expect(first).toMatchObject({ number: "228 1111", roomNumber: null });
    ids.plant1111 = first?.id ?? "";
  });

  test("Vorschlag nach 1111 ist 1112 bzw. 228 1112 00 (FA-203)", async () => {
    const suggestion = await call(
      owner,
      "get",
      `/building-groups/${ids.group}/suggestions?plantType=11`,
    );
    expect(suggestionSchema.parse(suggestion.body)).toEqual({
      plantCode: 1112,
      cabinetNumber: "228 1112 00",
    });
  });

  test("Anlagen 1116 und 2111; 1101 verletzt PR-08", async () => {
    for (const code of [1116, 2111]) {
      const plant = await call(owner, "post", `/cabinets/${ids.cabinet}/plants`, {
        code,
        name: `Anlage ${code}`,
      });
      expect(plant.status).toBe(201);
      if (code === 2111) {
        ids.plant2111 = plantSchema.parse(plant.body).id;
      }
    }
    const invalid = await call(owner, "post", `/cabinets/${ids.cabinet}/plants`, {
      code: 1101,
      name: "Falsch",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({ code: "PR-08" });
    const duplicate = await call(owner, "post", `/cabinets/${ids.cabinet}/plants`, {
      code: 2111,
      name: "Doppelt",
    });
    expect(duplicate.status).toBe(409);
  });

  test("Medienschränke führen je die Anlage 6500; 6500 nur dort (Nummerierungskatalog 4)", async () => {
    const numbers: Array<string> = [];
    for (const name of ["UV Mieter A", "UV Mieter B"]) {
      const created = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
        kind: "media",
        roomNumber: "UG01",
        plantRoomNumber: numbers.length === 0 ? "1-125" : "UG01",
        name,
        iwsCodeId: ids.iws,
      });
      expect(created.status).toBe(201);
      const cabinet = cabinetSchema.parse(created.body);
      numbers.push(cabinet.number);
      const detail = cabinetDetailSchema.parse(
        (await call(owner, "get", `/cabinets/${cabinet.id}`)).body,
      );
      expect(detail.roomNumber).toBe("UG01");
      expect(detail.plants).toMatchObject([
        { number: "228 6500", roomNumber: numbers.length === 1 ? "1-125" : "UG01" },
      ]);
      const other = await call(owner, "post", `/cabinets/${cabinet.id}/plants`, {
        code: 6511,
        name: "UV Zusatz",
      });
      expect(other.body).toMatchObject({ code: "SPECIAL_NUMBER" });
    }
    expect(numbers).toEqual(["228 6500.01", "228 6500.02"]);
    const misplaced = await call(owner, "post", `/cabinets/${ids.cabinet}/plants`, {
      code: 6500,
      name: "Falsch",
    });
    expect(misplaced.body).toMatchObject({ code: "SPECIAL_NUMBER" });
  });

  test("Schrank ohne Elektroschema 228 0000 00 nimmt normale Anlagen auf (Nummerierungskatalog 3.1)", async () => {
    const created = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
      kind: "no-schema",
      name: "Kein Elektroschema im Archiv FZAG",
      iwsCodeId: ids.iws,
    });
    expect(created.status).toBe(201);
    const cabinet = cabinetSchema.parse(created.body);
    expect(cabinet.number).toBe("228 0000 00");
    const plant = await call(owner, "post", `/cabinets/${cabinet.id}/plants`, {
      code: 5911,
      name: "IV-WC B20-0-415",
    });
    expect(plant.status).toBe(201);
    const second = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
      kind: "no-schema",
      name: "Zweiter",
      iwsCodeId: ids.iws,
    });
    expect(second.status).toBe(409);
  });

  test("Bauherr bestätigt; danach ändert nur er die Nummer", async () => {
    const detail = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${ids.cabinet}`)).body,
    );
    const confirmed = await call(owner, "post", `/cabinets/${ids.cabinet}/confirm`, {
      version: detail.version,
    });
    expect(confirmed.status).toBe(200);
    expect(cabinetSchema.parse(confirmed.body).numberStatus).toBe("confirmed");
    const stale = await call(owner, "post", `/cabinets/${ids.cabinet}/confirm`, {
      version: detail.version,
    });
    expect(stale.status).toBe(409);
  });
});

describe("Controller, Räume, MS/TP (FA-205 bis FA-210)", () => {
  test("dritter Controller erhält C, Device Name B015_228_1111_CAA und Instance 1502228", async () => {
    const proposal = async () =>
      cabinetDetailSchema.parse((await call(owner, "get", `/cabinets/${ids.cabinet}`)).body)
        .controllerSuggestion;
    const created: Array<z.infer<typeof savedControllerSchema>> = [];
    for (let index = 0; index < 3; index += 1) {
      if (index === 2) {
        expect(await proposal()).toEqual({
          letter: "C",
          deviceName: "B015_228_1111_CAA",
          deviceInstance: 1_502_228,
          instanceTaken: false,
        });
      }
      const response = await call(owner, "post", `/cabinets/${ids.cabinet}/controllers`, {
        ipAddress: "010.014.147.110",
        subnetMask: "255.255.255.0",
        gateway: index === 0 ? "10.14.148.1" : "10.14.147.1",
        plantIds: index === 0 ? [ids.plant1111, ids.plant2111] : [],
      });
      expect(response.status).toBe(201);
      created.push(savedControllerSchema.parse(response.body));
    }
    expect(created.map((entry) => entry.controller.letter)).toEqual(["A", "B", "C"]);
    expect(created[0]?.controller.ipAddress).toBe("10.14.147.110");
    // Gateway ausserhalb des Subnetzes ist nur eine Warnung (PR-10).
    expect(created[0]?.gatewayOutsideSubnet).toBe(true);
    expect(created[2]?.controller.deviceInstance).toBe(1_502_228);
    ids.controllerA = created[0]?.controller.id ?? "";
    ids.controllerC = created[2]?.controller.id ?? "";
    const detail = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${ids.cabinet}`)).body,
    );
    const controllerC = detail.controllers.find((controller) => controller.letter === "C");
    expect(controllerC?.deviceName).toBe("B015_228_1111_CAA");
    expect(
      detail.controllers.find((controller) => controller.letter === "A")?.plantIds,
    ).toHaveLength(2);
  });

  test("doppelte Device Instance wird blockiert (PR-09); ungültige IP ist PR-10", async () => {
    const duplicate = await call(owner, "post", `/cabinets/${ids.cabinet}/controllers`, {
      deviceInstance: 1_502_228,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({ code: "PR-09" });
    const invalid = await call(owner, "post", `/cabinets/${ids.cabinet}/controllers`, {
      ipAddress: "10.14.147.300",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({ code: "PR-10" });
  });

  test("FA-207: neue und geänderte VLAN-IDs werden auch serverseitig geprüft", async () => {
    const invalid = await call(owner, "post", `/cabinets/${ids.cabinet}/controllers`, {
      vlan: "4095",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({ code: "INVALID_VLAN" });
    const url = `/controllers/${ids.controllerC}`;
    const current = cabinetDetailSchema
      .parse((await call(owner, "get", `/cabinets/${ids.cabinet}`)).body)
      .controllers.find((row) => row.id === ids.controllerC);
    if (!current) {
      throw new Error("CAA fehlt");
    }
    const { version, description, location, ipAddress, subnetMask, gateway, deviceInstance } =
      current;
    const header = {
      version,
      description,
      location,
      ipAddress,
      subnetMask,
      gateway,
      deviceInstance,
    };
    expect((await call(owner, "patch", url, { ...header, vlan: "0" })).status).toBe(422);
    await database.admin.query("update sps_controller set vlan='GA alt' where id=$1", [
      ids.controllerC,
    ]);
    const kept = await call(owner, "patch", url, {
      ...header,
      vlan: "GA alt",
      description: "Werkstatt",
    });
    expect(kept.status).toBe(200);
    const saved = savedControllerSchema.parse(kept.body).controller;
    expect(saved.vlan).toBe("GA alt");
    const changed = await call(owner, "patch", url, {
      ...header,
      version: saved.version,
      vlan: "0001",
    });
    expect(savedControllerSchema.parse(changed.body).controller.vlan).toBe("1");
  });

  test("PR-10: ungültige Maske ohne Gateway wird am Server abgewiesen", async () => {
    const invalid = await call(owner, "post", `/cabinets/${ids.cabinet}/controllers`, {
      ipAddress: "192.0.2.12",
      subnetMask: "255.0.255.0",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({
      code: "PR-10",
      message: expect.stringContaining("Subnetzmaske"),
    });
  });

  test("FA-208, FA-708: mehrere SPS pro Anlage, keine verlorene Zuordnung", async () => {
    const cabinet = async () =>
      cabinetDetailSchema.parse((await call(owner, "get", `/cabinets/${ids.cabinet}`)).body);
    const controller = async () => (await cabinet()).controllers.find((row) => row.letter === "B");
    const before = await controller();
    if (!before) {
      throw new Error("BAA fehlt");
    }
    const path = `/controllers/${before.id}/plants`;
    const input = { version: before.version, plantIds: [ids.plant2111] };
    expect((await call(owner, "put", path, { plantIds: [] })).status).toBe(400);
    const writes = await Promise.all([
      call(owner, "put", path, input),
      call(owner, "put", path, { ...input, plantIds: [ids.plant1111] }),
    ]);
    expect(writes.map((row) => row.status).sort((a, b) => a - b)).toEqual([204, 409]);
    expect(writes.find((row) => row.status === 409)?.body).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    const saved = await controller();
    if (!saved) {
      throw new Error("BAA fehlt nach der Zuordnung");
    }
    const version = before.version + 1;
    expect(saved.version).toBe(version);
    expect(saved.plantIds).toEqual(writes[0]?.status === 204 ? [ids.plant2111] : [ids.plant1111]);
    expect((await cabinet()).controllers.find((row) => row.letter === "A")?.plantIds).toHaveLength(
      2,
    );
    expect((await call(owner, "put", path, { version, plantIds: saved.plantIds })).status).toBe(
      204,
    );
    expect((await call(owner, "put", path, { version, plantIds: [] })).status).toBe(204);
    expect(await controller()).toMatchObject({ version: version + 1, plantIds: [] });
  });

  test("ein Controller steuert nur Anlagen seines Schaltschranks (FA-208)", async () => {
    const other = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
      kind: "standard",
      firstPlant: 3611,
      name: "Unterstation",
      iwsCodeId: ids.iws,
    });
    ids.otherCabinet = cabinetSchema.parse(other.body).id;
    const proposal = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${ids.otherCabinet}`)).body,
    );
    expect(proposal.controllerSuggestion).toEqual({
      letter: "A",
      deviceName: "B015_228_3611_AAA",
      deviceInstance: 1_500_228,
      instanceTaken: true,
    });
    // Der Vorschlag 1500228 ist schon an A in 1111 00 vergeben (PR-09); dann wird manuell gesetzt.
    const suggested = await call(owner, "post", `/cabinets/${ids.otherCabinet}/controllers`, {});
    expect(suggested.body).toMatchObject({ code: "PR-09" });
    const controller = await call(owner, "post", `/cabinets/${ids.otherCabinet}/controllers`, {
      deviceInstance: 1_510_228,
    });
    const { id, version } = savedControllerSchema.parse(controller.body).controller;
    const foreign = await call(owner, "put", `/controllers/${id}/plants`, {
      version,
      plantIds: [ids.plant1111],
    });
    expect(foreign.status).toBe(409);
    expect(foreign.body).toMatchObject({ code: "FA-208" });
  });

  test("dritter Raum erhält R03; MS/TP-Gerät erhält ABA", async () => {
    for (const [roomNumber, name] of [
      ["1-125", "Zentrale"],
      ["1-130", "Büro"],
      ["1-146", "Ruheraum"],
    ] as const) {
      expect(
        (
          await call(owner, "post", `/plants/${ids.plant2111}/rooms`, {
            kind: "R",
            roomNumber,
            name,
          })
        ).status,
      ).toBe(201);
    }
    const rooms = z
      .array(roomSchema)
      .parse((await call(owner, "get", `/plants/${ids.plant2111}/rooms`)).body);
    expect(rooms.find((room) => room.roomNumber === "1-146")?.code).toBe("R03");
    const mstp = await call(owner, "post", `/controllers/${ids.controllerA}/mstp-devices`, {
      name: "Raumregler",
    });
    expect(mstp.status).toBe(201);
    expect(mstp.body).toMatchObject({ letter: "B", gaDevice: "ABA" });
  });
});

describe("Umbenennen der Objektnamen (FA-201, FA-204)", () => {
  test("neue Anlagenummer und neuer IWS-Code benennen gespeicherte Objekte um", async () => {
    const admin = database.admin;
    const catalog = await insertId(
      admin,
      "insert into catalog_version (tenant_id, number, label) values ($1, 1, 'Master V2.2.3')",
      [tenant],
    );
    await admin.query(
      `insert into object_data_template (tenant_id, catalog_version_id, pattern, title, template_version, objects)
       values ($1, $2, 'AaaVtlNN', 'Ventil', 1, '[]')`,
      [tenant, catalog],
    );
    const device = await insertId(
      admin,
      `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position,
         catalog_version_id, template_pattern, template_version)
       values ($1, $2, $3, 'R03', 'Vtl', 14, $4, 'AaaVtlNN', 1)`,
      [tenant, ids.controllerA, ids.plant2111, catalog],
    );
    await admin.query(
      `insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description)
       values ($1, $2, $3, 'AO', 1, 'B015_228_2111_AAA_R03Vtl14_AO01', 'Ventil Stellsignal')`,
      [tenant, device, ids.controllerA],
    );
    // FA-208: Eine belegte Zuordnung bleibt samt Versionsstand erhalten.
    const blocked = await call(owner, "put", `/controllers/${ids.controllerA}/plants`, {
      version: 1,
      plantIds: [],
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: "INVALID_REFERENCE" });
    expect(
      cabinetDetailSchema
        .parse((await call(owner, "get", `/cabinets/${ids.cabinet}`)).body)
        .controllers.find((entry) => entry.letter === "A"),
    ).toMatchObject({
      version: 1,
      plantIds: expect.arrayContaining([ids.plant2111, ids.plant1111]),
    });
    const plant = plantSchema.parse(
      (await call(owner, "post", `/plants/${ids.plant2111}/confirm`, { version: 1 })).body,
    );
    const renumber = () =>
      call(owner, "post", `/plants/${ids.plant2111}/number`, {
        code: 2112,
        version: plant.version,
      });
    // FA-204, FA-708: dieselbe SPS-Lesesperre wie bei einer laufenden Geräteänderung.
    const lock = await admin.connect();
    let renumbered: request.Response;
    try {
      await lock.query("begin");
      await lock.query("select id from sps_controller where id=$1 for share", [ids.controllerA]);
      renumbered = await waitForConcurrentWrite(lock, renumber());
    } finally {
      await lock.query("rollback");
      lock.release();
    }
    expect(renumbered.status).toBe(200);
    expect(renumbered.body).toMatchObject({
      renamed: 1,
      skipped: [],
      cabinetRenumbered: false,
      plant: { code: 2112 },
    });
    const iws = await call(owner, "patch", `/iws-codes/${ids.iws}`, {
      letter: "B",
      number: 16,
      version: 1,
    });
    expect(iws.body).toMatchObject({ renamed: 1 });
    const { rows } = await admin.query<{ object_name: string }>(
      "select object_name from bacnet_object where field_device_id = $1",
      [device],
    );
    expect(rows[0]?.object_name).toBe("B016_228_2112_AAA_R03Vtl14_AO01");
    const versions = await admin.query<{ version: number }>(
      "select version from bacnet_object where field_device_id = $1",
      [device],
    );
    // Jede Umbenennung erhöht die Version, damit offene Entwürfe den Konflikt sehen (FA-708).
    expect(versions.rows[0]?.version).toBe(3);
    const aggregate = await admin.query<{ version: number }>(
      "select version from field_device where id=$1",
      [device],
    );
    expect(aggregate.rows[0]?.version).toBe(3);
    // Alte und neue Namen pro Objekt in seiner Historie (FA-204, FA-704).
    const audit = await admin.query<{ old_values: { objectName: string } }>(
      "select old_values from audit_log where entity = 'bacnet_object' and operation = 'update' and old_values ? 'objectName' order by id",
    );
    expect(audit.rows.map((row) => row.old_values.objectName)).toEqual([
      "B015_228_2111_AAA_R03Vtl14_AO01",
      "B015_228_2112_AAA_R03Vtl14_AO01",
    ]);
    const events = await admin.query<{ count: string }>(
      "select count(*) from domain_event where entity = 'bacnet_object' and operation = 'bulk-update'",
    );
    expect(Number(events.rows[0]?.count)).toBe(2);
  });

  test("FA-201, FA-204, FA-708: IWS-Wirkung vorab, kein Umbenennen gesperrter Controller und keine Teiländerungen", async () => {
    const path = `/iws-codes/${ids.iws}`;
    const values = { letter: "B", number: 17, version: 2 };
    const url = `/cabinets/${ids.cabinet}`;
    const current = async () => cabinetDetailSchema.parse((await call(owner, "get", url)).body);
    expect((await call(planner, "get", path + "/impact")).status).toBe(403);
    expect((await call(planner, "patch", path, values)).status).toBe(403);
    const impact = await call(owner, "get", path + "/impact");
    expect(impact.status).toBe(200);
    expect(impact.body).toMatchObject({ controllers: 4, objects: 1, locked: 0, version: 2 });
    expect((await call(owner, "patch", path, { ...values, version: 1 })).body).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    const before = await current();
    const other = iwsCodeSchema.parse(
      (await call(owner, "post", "/iws-codes", { letter: "Z", number: 887 })).body,
    );
    const set = "/building-groups/" + ids.group + "/iws-codes";
    const groupVersion = before.buildingGroup.version;
    expect(
      (await call(owner, "put", set, { version: groupVersion, iwsCodeIds: [ids.iws, other.id] }))
        .status,
    ).toBe(204);
    const edit = {
      name: before.name,
      roomNumber: before.roomNumber,
      remark: before.remark,
      version: before.version,
    };
    const status = async (value: string) =>
      database.admin.query("update sps_controller set status=$2 where id=$1", [
        ids.controllerA,
        value,
      ]);
    try {
      await status("released-phase-3");
      expect((await call(owner, "get", path + "/impact")).body).toMatchObject({ locked: 1 });
      for (const [route, body] of [
        [path, values],
        [url, { ...edit, iwsCodeId: other.id }],
      ] as const) {
        const blocked = await call(owner, "patch", route, body);
        expect(blocked.status).toBe(403);
        expect(blocked.body).toMatchObject({ code: "CONTROLLER_LOCKED" });
      }
      const plant = plantSchema.parse(
        (await current()).plants.find((row) => row.id === ids.plant2111),
      );
      const renumber = await call(owner, "post", `/plants/${ids.plant2111}/number`, {
        code: 2113,
        version: plant.version,
      });
      expect(renumber.status).toBe(403);
      expect(renumber.body).toMatchObject({ code: "CONTROLLER_LOCKED" });
      expect(await current()).toMatchObject({
        version: before.version,
        iwsCode: { id: ids.iws, letter: "B", number: 16, version: 2 },
      });
      expect(
        (await database.admin.query("select object_name from bacnet_object")).rows,
      ).toContainEqual({ object_name: "B016_228_2112_AAA_R03Vtl14_AO01" });
      // Ein gleichzeitiger Wechsel muss den korrigierten Zielcode verwenden.
      await status("draft");
      const lock = await database.admin.connect();
      try {
        await lock.query("begin");
        await lock.query("update iws_code set number=888,version=version+1 where id=$1", [
          other.id,
        ]);
        const assigned = await waitForConcurrentWrite(
          lock,
          call(owner, "patch", url, { ...edit, iwsCodeId: other.id }),
        );
        const after = await current();
        const savedNames = (await database.admin.query("select object_name from bacnet_object"))
          .rows;
        if (after.iwsCode?.id === other.id) {
          expect(
            (
              await call(owner, "patch", url, {
                ...edit,
                iwsCodeId: ids.iws,
                version: after.version,
              })
            ).status,
          ).toBe(200);
        }
        expect(assigned.status).toBe(200);
        expect(savedNames).toContainEqual({ object_name: "Z888_228_2112_AAA_R03Vtl14_AO01" });
      } finally {
        await lock.query("rollback");
        lock.release();
      }
    } finally {
      await status("draft");
      expect(
        (await call(owner, "put", set, { version: groupVersion + 1, iwsCodeIds: [ids.iws] }))
          .status,
      ).toBe(204);
    }
    expect(
      (
        await call(owner, "patch", url, {
          ...edit,
          version: (await current()).version,
          iwsCodeId: null,
        })
      ).body,
    ).toMatchObject({
      code: "IWS_HAS_OBJECTS",
    });
  });

  test("Zähler im Explorer (FA-551)", async () => {
    const cabinets = z
      .array(cabinetSummarySchema)
      .parse((await call(owner, "get", `/building-groups/${ids.group}/cabinets`)).body);
    expect(cabinets.find((cabinet) => cabinet.id === ids.cabinet)?.counts).toEqual({
      fieldDevices: 1,
      objects: 1,
    });
    const groups = z
      .array(buildingGroupSummarySchema)
      .parse((await call(owner, "get", "/building-groups")).body);
    expect(groups[0]).toMatchObject({ cabinetCount: 5, counts: { fieldDevices: 1, objects: 1 } });
  });
});

describe("Projekte und Sichtbarkeit (FA-104, FA-301 bis FA-304)", () => {
  test("Enddatum vor Start wird abgelehnt (FA-301)", async () => {
    const invalid = await call(owner, "post", "/projects", {
      name: "Falsch",
      startDate: "2027-01-01",
      endDate: "2026-01-01",
    });
    expect(invalid.status).toBe(400);
  });

  test("ein Schaltschrank liegt höchstens in einem aktiven Projekt (FA-304)", async () => {
    const first = projectSchema.parse(
      (
        await call(owner, "post", "/projects", {
          name: "Busgate Süd",
          startDate: "2026-01-01",
          endDate: "2027-12-31",
        })
      ).body,
    );
    ids.project = first.id;
    ids.pastProject = first.id;
    expect(first).toMatchObject({ startDate: "2026-01-01", endDate: "2027-12-31", status: "open" });
    expect((await call(owner, "put", `/projects/${first.id}/cabinets/${ids.cabinet}`)).status).toBe(
      204,
    );
    const second = projectSchema.parse(
      (
        await call(owner, "post", "/projects", {
          name: "Sanierung",
          startDate: "2026-06-01",
          endDate: "2026-12-31",
        })
      ).body,
    );
    const conflict = await call(owner, "put", `/projects/${second.id}/cabinets/${ids.cabinet}`);
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: "FA-304" });
    expect(String(conflict.body.message)).toContain("Busgate Süd");

    const closed = projectSchema.parse(
      (await call(owner, "post", `/projects/${second.id}/close`, { version: second.version })).body,
    );
    expect(closed.status).toBe("closed");
    expect(closed.closedAt).not.toBeNull();
    expect(
      (await call(owner, "put", `/projects/${second.id}/cabinets/${ids.cabinet}`)).status,
    ).toBe(409);

    // Abschliessen des ersten Projekts gibt den Schrank frei; Wiedereröffnen kollidiert dann (FA-304).
    const firstClosed = projectSchema.parse(
      (await call(owner, "post", `/projects/${first.id}/close`, { version: first.version })).body,
    );
    const third = projectSchema.parse(
      (
        await call(owner, "post", "/projects", {
          name: "Folgeprojekt",
          startDate: "2027-01-01",
          endDate: "2027-12-31",
        })
      ).body,
    );
    expect((await call(owner, "put", `/projects/${third.id}/cabinets/${ids.cabinet}`)).status).toBe(
      204,
    );
    const reopen = await call(owner, "post", `/projects/${first.id}/reopen`, {
      version: firstClosed.version,
    });
    expect(reopen.status).toBe(409);
    expect(reopen.body).toMatchObject({ code: "FA-304" });
    ids.project = third.id;
  });

  test("FA-302, FA-104: Zugang nur über ein abgeschlossenes Projekt zeigt den Schrank ohne Objektlisten", async () => {
    // Der Schrank ist auch einem Folgeprojekt zugeordnet. Dort ist der Planer noch nicht Mitglied.
    await database.admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1,$2,$3,'edit')",
      [tenant, ids.pastProject, plannerId],
    );
    try {
      const path = searchPath("ABA", ids.pastProject);
      const search = await call(planner, "get", path);
      expect(search.body).toMatchObject({
        total: 1,
        entries: [{ gaDevice: "ABA", canOpenObjectLists: false }],
      });
      expect((await call(planner, "get", `/cabinets/${ids.cabinet}`)).body).toMatchObject({
        canEdit: false,
        canOpenObjectLists: false,
      });
      expect(
        (await call(planner, "get", `/controllers/${ids.controllerA}/field-devices`)).status,
      ).toBe(404);
      expect((await call(owner, "get", path)).body).toMatchObject({
        entries: [{ gaDevice: "ABA", canOpenObjectLists: true }],
      });
    } finally {
      await database.admin.query(
        "delete from project_member where tenant_id=$1 and project_id=$2 and user_id=$3",
        [tenant, ids.pastProject, plannerId],
      );
    }
  });

  test("Planer sieht nur Schränke seines Projekts und bearbeitet sie in Phase 3", async () => {
    await database.admin.query(
      "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit'), ($1, $2, $4, 'edit')",
      [tenant, ids.project, plannerId, contractorId],
    );
    const groups = z
      .array(buildingGroupSummarySchema)
      .parse((await call(planner, "get", "/building-groups")).body);
    expect(groups).toMatchObject([{ cabinetCount: 1 }]);
    const cabinets = z
      .array(cabinetSummarySchema)
      .parse((await call(planner, "get", `/building-groups/${ids.group}/cabinets`)).body);
    expect(cabinets.map((cabinet) => cabinet.id)).toEqual([ids.cabinet]);
    expect(cabinets[0]?.canEdit).toBe(true);
    expect((await call(planner, "get", `/cabinets/${ids.otherCabinet}`)).status).toBe(404);
    const room = await call(planner, "post", `/plants/${ids.plant1111}/rooms`, {
      kind: "Z",
      roomNumber: "1-125",
      name: "Zone Nord",
    });
    expect(room.status).toBe(201);
    expect(room.body).toMatchObject({ code: "Z01" });
    // Bestätigte Nummern ändert nur der Bauherr (FA-204).
    const renumber = await call(planner, "post", `/cabinets/${ids.cabinet}/number`, {
      firstPlant: 1112,
      version: 99,
    });
    expect(renumber.status).toBe(403);
    expect(
      (
        await call(planner, "post", "/projects", {
          name: "X",
          startDate: "2026-01-01",
          endDate: "2026-02-01",
        })
      ).status,
    ).toBe(403);
  });

  test("FA-201, FA-302: Suche nach GA, Namen, IWS, IP und Schrank nur mit sichtbarem Pfad", async () => {
    const search = async (q: string, projectId?: string) => {
      const response = await call(planner, "get", searchPath(q, projectId));
      expect(response.status).toBe(200);
      return explorerSearchSchema.parse(response.body);
    };
    const aba = {
      cabinetId: ids.cabinet,
      number: "228 1111 00",
      groupName: "Busgate Süd",
      gaDevice: "ABA",
      deviceName: "B016_228_1111_ABA",
      description: "Raumregler",
      canOpenObjectLists: true,
    };
    for (const q of ["aba", "RAUMREGLER", "B016_228_1111_aba"]) {
      expect(await search(q, ids.project)).toMatchObject({ total: 1, entries: [aba] });
    }
    expect(await search("10.14.147.110")).toMatchObject({
      total: 3,
      entries: expect.arrayContaining([
        expect.objectContaining({ gaDevice: "BAA", ipAddress: "10.14.147.110" }),
      ]),
    });
    for (const q of ["228111100", "228 1111 00", "228_1111_00", "B16", "B016"]) {
      expect(await search(q)).toMatchObject({
        entries: expect.arrayContaining([
          expect.objectContaining({ cabinetId: ids.cabinet, gaDevice: null }),
        ]),
      });
    }
    expect(await search("Unterstation")).toEqual({ entries: [], total: 0 });
    expect(await search("B016_228_3611_AAA")).toEqual({ entries: [], total: 0 });
    expect(await search("ABA", ids.pastProject)).toEqual({ entries: [], total: 0 });
    expect((await call(owner, "get", searchPath("Unterstation", ids.project))).body).toEqual({
      entries: [],
      total: 0,
    });
    expect((await call(owner, "get", searchPath("Unterstation"))).body).toMatchObject({
      total: 1,
      entries: [{ cabinetId: ids.otherCabinet }],
    });
    expect((await call(owner, "get", searchPath("ABA", ids.pastProject))).body).toMatchObject({
      total: 1,
    });
    expect((await call(owner, "get", searchPath("ABA") + "&offset=1")).body).toEqual({
      total: 1,
      entries: [],
    });
    expect((await call(owner, "get", searchPath("  "))).status).toBe(400);
    expect((await call(owner, "get", searchPath("abc") + "&q=def")).status).toBe(400);
    expect((await call(owner, "get", searchPath("a".repeat(201)))).status).toBe(400);
  });

  test("Unternehmer sieht, bearbeitet aber die Struktur nicht", async () => {
    expect((await call(contractor, "get", `/cabinets/${ids.cabinet}`)).status).toBe(200);
    const room = await call(contractor, "post", `/plants/${ids.plant1111}/rooms`, {
      kind: "R",
      roomNumber: "1-200",
      name: "Lager",
    });
    expect(room.status).toBe(403);
  });

  test("Planer in Phase 5 bearbeitet nicht mehr (Kapitel 2.4)", async () => {
    const project = projectSchema.parse(
      (await call(owner, "get", `/projects/${ids.project}`)).body,
    );
    await call(owner, "patch", `/projects/${ids.project}`, {
      name: project.name,
      phase: "phase-5",
      startDate: project.startDate,
      endDate: project.endDate,
      version: project.version,
    });
    const room = await call(planner, "post", `/plants/${ids.plant1111}/rooms`, {
      kind: "R",
      roomNumber: "1-201",
      name: "Lager",
    });
    expect(room.status).toBe(403);
    const projects = z.array(projectSchema).parse((await call(planner, "get", "/projects")).body);
    expect(projects.map((entry) => entry.id)).toEqual([ids.project]);
  });

  test("FA-207, PR-17: Unternehmer pflegt nur den B-PAT einer ausführbaren SPS mit Projekt-Schreibrecht", async () => {
    const url = `/controllers/${ids.controllerC}`;
    const load = async () => {
      const detail = cabinetDetailSchema.parse(
        (await call(contractor, "get", `/cabinets/${ids.cabinet}`)).body,
      );
      const sps = detail.controllers.find((row) => row.id === ids.controllerC);
      if (!sps) {
        throw new Error("CAA fehlt");
      }
      return sps;
    };
    const status = (value: string) =>
      database.admin.query("update sps_controller set status=$2 where id=$1", [
        ids.controllerC,
        value,
      ]);
    const access = (value: string) =>
      database.admin.query(
        "update project_member set access=$3 where project_id=$1 and user_id=$2",
        [ids.project, contractorId, value],
      );
    const initial = await load();
    const data = {
      version: initial.version,
      deviceInstance: initial.deviceInstance,
      description: "Lüftung",
      location: "1-125",
      ipAddress: "192.000.002.021",
      subnetMask: "255.255.255.0",
      gateway: "192.0.2.1",
      vlan: "40",
    };
    expect((await call(contractor, "patch", url, data)).status).toBe(403);
    try {
      await status("execution-phase-5");
      expect((await call(planner, "patch", url, data)).status).toBe(403);
      expect(
        (await call(contractor, "put", url + "/plants", { version: initial.version, plantIds: [] }))
          .status,
      ).toBe(403);
      expect((await call(contractor, "post", url + "/mstp-devices", { name: "Bus" })).status).toBe(
        403,
      );
      const saved = await call(contractor, "patch", url, data);
      expect(saved.status).toBe(200);
      expect(
        cabinetDetailSchema.parse((await call(contractor, "get", `/cabinets/${ids.cabinet}`)).body)
          .controllerSuggestion,
      ).toBeNull();
      expect(await load()).toMatchObject({
        canEditHeader: true,
        canEditStructure: false,
        ipAddress: "192.0.2.21",
        version: initial.version + 1,
      });
      expect((await call(contractor, "patch", url, data)).status).toBe(409);
      await access("read-only");
      expect(await load()).toMatchObject({ canEditHeader: false });
      expect((await call(contractor, "patch", url, data)).status).toBe(403);
      await access("edit");
      await status("review-phase-5");
      expect(await load()).toMatchObject({ canEditHeader: false });
      expect((await call(contractor, "patch", url, data)).status).toBe(403);
    } finally {
      await status("draft");
      await access("edit");
    }
  });
});

describe("Fehler rollen alles zurück (Review M5, H1)", () => {
  test("Schaltschrank mit belegter erster Anlage: 409 und kein halber Schrank", async () => {
    const before = await database.admin.query("select id from control_cabinet");
    const response = await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
      kind: "standard",
      firstPlant: 1116,
      name: "Doppelt",
    });
    expect(response.status).toBe(409);
    const after = await database.admin.query("select id from control_cabinet");
    expect(after.rows).toHaveLength(before.rows.length);
  });

  test("Controller mit Anlage eines fremden Schranks: FA-208 und kein Controller", async () => {
    const before = await database.admin.query("select id from sps_controller");
    const response = await call(owner, "post", `/cabinets/${ids.otherCabinet}/controllers`, {
      deviceInstance: 1_520_228,
      plantIds: [ids.plant1111],
    });
    expect(response.body).toMatchObject({ code: "FA-208" });
    const after = await database.admin.query("select id from sps_controller");
    expect(after.rows).toHaveLength(before.rows.length);
  });

  test("FA-201, FA-708: reine IWS-Zuordnung erhöht die Gruppenversion und verhindert verlorene Änderungen", async () => {
    const group = buildingGroupSchema.parse(
      (await call(owner, "post", "/building-groups", { number: 133, name: "Test Nord" })).body,
    );
    const path = "/building-groups/" + group.id;
    const put = path + "/iws-codes";
    const body = { name: group.name, sector: null, version: group.version, iwsCodeIds: [ids.iws] };
    const linked = await call(owner, "patch", path, body);
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ version: group.version + 1 });
    const version = buildingGroupSchema.parse(linked.body).version;
    expect((await call(owner, "put", put, { iwsCodeIds: [] })).status).toBe(400);
    expect((await call(owner, "put", put, { version: group.version, iwsCodeIds: [] })).status).toBe(
      409,
    );
    expect(
      (await call(owner, "patch", path, { ...body, sector: "Süd", iwsCodeIds: [] })).status,
    ).toBe(409);
    const again = await call(owner, "patch", path, { ...body, version });
    expect(again.body).toMatchObject({ version });
    const list = z
      .array(buildingGroupSummarySchema)
      .parse((await call(owner, "get", "/building-groups")).body);
    expect(list.find((row) => row.id === group.id)).toMatchObject({
      version,
      sector: null,
      iwsCodes: [{ id: ids.iws }],
    });
    const outcomes = await Promise.all([
      call(owner, "patch", path, { ...body, version, sector: "Ost" }),
      call(owner, "put", put, { version, iwsCodeIds: [] }),
    ]);
    expect(outcomes.filter((r) => r.status === 409)).toHaveLength(1);
    expect(outcomes.filter((r) => [200, 204].includes(r.status))).toHaveLength(1);
  });

  test("Gruppe mit IWS-Codes in einem Schritt; fehlerhafte Zuordnung legt keine Gruppe an (M6)", async () => {
    const created = await call(owner, "post", "/building-groups", {
      number: 131,
      name: "Dock A",
      iwsCodeIds: [ids.iws],
    });
    expect(created.status).toBe(201);
    const failed = await call(owner, "post", "/building-groups", {
      number: 132,
      name: "Dock B",
      iwsCodeIds: ["00000000-0000-4000-8000-000000000000"],
    });
    expect(failed.status).toBe(409);
    const { rows } = await database.admin.query("select id from building_group where number = 132");
    expect(rows).toHaveLength(0);
  });
});

describe("Nummern von Schrank und erster Anlage (FA-204, geklärt am 8.12.2026)", () => {
  test("neue Nummer der ersten Anlage führt die Schrank-Nr. nur auf Wunsch mit", async () => {
    const created = cabinetSchema.parse(
      (
        await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
          kind: "standard",
          firstPlant: 4211,
          name: "Sanitär",
        })
      ).body,
    );
    const detail = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    const plant = detail.plants[0];
    const moved = await call(owner, "post", `/plants/${plant?.id ?? ""}/number`, {
      code: 4212,
      withCabinet: true,
      version: plant?.version ?? 0,
    });
    expect(moved.body).toMatchObject({ cabinetRenumbered: true, plant: { code: 4212 } });
    const after = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    expect(after.number).toBe("228 4212 00");
    const back = await call(owner, "post", `/cabinets/${created.id}/number`, {
      firstPlant: 4213,
      withPlant: true,
      version: after.version,
    });
    expect(back.status).toBe(200);
    const last = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    expect([last.number, last.plants[0]?.code]).toEqual(["228 4213 00", 4213]);
    const taken = await call(owner, "post", `/cabinets/${created.id}/number`, {
      firstPlant: 1116,
      version: last.version,
    });
    expect(taken.body).toMatchObject({ code: "PLANT_ELSEWHERE" });
  });

  test("tiefere Anlage im Schrank: Schrank-Nr. übernimmt sie nur auf Wunsch (FA-204, geklärt am 9.12.2026)", async () => {
    const created = cabinetSchema.parse(
      (
        await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
          kind: "standard",
          firstPlant: 4513,
          name: "Sprinkler",
        })
      ).body,
    );
    const kept = await call(owner, "post", `/cabinets/${created.id}/plants`, {
      code: 4512,
      name: "Druckerhöhung",
    });
    expect(kept.status).toBe(201);
    const unchanged = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    expect(unchanged.number).toBe("228 4513 00");
    const adopted = await call(owner, "post", `/cabinets/${created.id}/plants`, {
      code: 4511,
      name: "Sprinkler Nord",
      withCabinet: true,
    });
    expect(adopted.status).toBe(201);
    const after = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    expect(after.number).toBe("228 4511 00");
    // Umnummerieren einer anderen Anlage auf eine tiefere Nummer fragt ebenso.
    const other = after.plants.find((plant) => plant.code === 4512);
    const moved = await call(owner, "post", `/plants/${other?.id ?? ""}/number`, {
      code: 4411,
      withCabinet: true,
      version: other?.version ?? 0,
    });
    expect(moved.body).toMatchObject({ cabinetRenumbered: true, plant: { code: 4411 } });
    const last = cabinetDetailSchema.parse(
      (await call(owner, "get", `/cabinets/${created.id}`)).body,
    );
    expect(last.number).toBe("228 4411 00");
  });

  test("automatische Nummer: gleichzeitig angelegte Anlagen erhalten verschiedene Nummern (FA-203, 9.12.2026)", async () => {
    const created = cabinetSchema.parse(
      (
        await call(owner, "post", `/building-groups/${ids.group}/cabinets`, {
          kind: "standard",
          firstPlant: 7111,
          name: "Elektro",
        })
      ).body,
    );
    const responses = await Promise.all(
      [1, 2, 3].map(async (index) =>
        call(owner, "post", `/cabinets/${created.id}/plants`, {
          plantType: 71,
          name: `Elektro ${index}`,
        }),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([201, 201, 201]);
    const codes = responses
      .map((response) => z.object({ code: z.int() }).parse(response.body).code)
      .toSorted((a, b) => a - b);
    expect(codes).toEqual([7112, 7113, 7114]);
  });
});

test("FA-209 #235: paralleles Anlegen unter BAA übernimmt nur die bestätigte Vorschau", async () => {
  const detail = async () =>
    cabinetDetailSchema
      .parse((await call(owner, "get", "/cabinets/" + ids.cabinet)).body)
      .controllers.find((c) => c.letter === "B");
  const before = await detail();
  if (!before) {
    throw Error("BAA fehlt");
  }
  const path = "/controllers/" + before.id + "/mstp-devices";
  expect((await call(owner, "post", path, { name: "Bus", expectedGaDevice: "BBB" })).status).toBe(
    400,
  );
  expect((await call(owner, "post", path, { name: "Bus", expectedGaDevice: "ABA" })).status).toBe(
    409,
  );
  const writes = await Promise.all(
    ["Nord", "West"].map((name) => call(owner, "post", path, { name, expectedGaDevice: "BBA" })),
  );
  expect(writes.map((result) => result.status).sort((a, b) => a - b)).toEqual([201, 409]);
  expect(writes.find((r) => r.status === 409)?.body).toMatchObject({
    code: "MSTP_PREVIEW_CHANGED",
  });
  const [bus] = (await detail())?.mstpDevices ?? [];
  if (!bus) {
    throw Error("BBA fehlt");
  }
  expect(bus.gaDevice).toBe("BBA");
  const renamed = await call(owner, "patch", "/mstp-devices/" + bus.id, {
    version: bus.version,
    name: "Raumregler",
  });
  expect(renamed.body).toMatchObject({ gaDevice: "BBA", name: "Raumregler" });
  expect((await call(owner, "post", path, { name: "Süd", expectedGaDevice: "BCA" })).status).toBe(
    201,
  );
  expect((await detail())?.mstpDevices.map((row) => row.gaDevice)).toEqual(["BBA", "BCA"]);
});

const setScheme = async (scheme: unknown) =>
  database.admin.query("update tenant set naming_scheme=$1 where id=$2", [
    JSON.stringify(scheme),
    tenant,
  ]);
const path = (id: string) => "/cabinets/" + id;

test("FA-101 PR-01 #244 · Schema ohne IWS zählt SPS über IWS-Grenzen und benutzt dasselbe Suchziel", async () => {
  const iws = async (number: number) =>
    iwsCodeSchema.parse((await call(owner, "post", "/iws-codes", { letter: "E", number })).body).id;
  const first = await iws(31),
    second = await iws(32);
  const group = buildingGroupSchema.parse(
    (
      await call(owner, "post", "/building-groups", {
        number: 268,
        name: "West",
        iwsCodeIds: [first, second],
      })
    ).body,
  );
  const cabinet = async (iwsCodeId: string) =>
    cabinetSchema.parse(
      (
        await call(owner, "post", `/building-groups/${group.id}/cabinets`, {
          kind: "media",
          name: "UV",
          iwsCodeId,
        })
      ).body,
    );
  const a = await cabinet(first),
    b = await cabinet(second);

  const proposal = async (id: string) =>
    cabinetDetailSchema.parse((await call(owner, "get", path(id))).body).controllerSuggestion;
  await setScheme({
    separator: "-",
    segments: ["buildingGroup", "plant", "gaDevice", "deviceTag", "object"],
  });
  try {
    expect(await proposal(a.id)).toMatchObject({ letter: "A", deviceName: "268-6500-AAA" });
    expect(
      (
        await call(owner, "post", path(a.id) + "/controllers", {
          deviceInstance: 3_100_268,
          expected: { letter: "A", deviceName: "268-6500-AAA" },
        })
      ).status,
    ).toBe(201);
    expect(await proposal(b.id)).toMatchObject({ letter: "B", deviceName: "268-6500-BAA" });
    const created = await call(owner, "post", path(b.id) + "/controllers", {
      deviceInstance: 3_200_268,
      expected: { letter: "B", deviceName: "268-6500-BAA" },
    });
    expect(created.status).toBe(201);
    expect((await call(owner, "get", searchPath("268-6500-BAA"))).body).toMatchObject({
      total: 1,
      entries: [{ cabinetId: b.id, deviceName: "268-6500-BAA" }],
    });
    await expect(
      database.admin.query(
        "update sps_controller set letter='A' where tenant_id=$1 and control_cabinet_id=$2",
        [tenant, b.id],
      ),
    ).rejects.toMatchObject({ code: "23505", constraint: "sps_controller_device_name_uq" });
  } finally {
    await setScheme(FZAG_NAMING_SCHEME);
  }
});

test("PR-01 FA-205 #244 · Gerätevorschlag und Zuordnung schützen gleich nummerierte Medienschränke", async () => {
  const createIws = async (number: number) =>
    iwsCodeSchema.parse((await call(owner, "post", "/iws-codes", { letter: "D", number })).body).id;
  const first = await createIws(21);
  const second = await createIws(22);
  const group = buildingGroupSchema.parse(
    (
      await call(owner, "post", "/building-groups", {
        number: 258,
        name: "Nord",
        iwsCodeIds: [first, second],
      })
    ).body,
  );
  const media = async (iwsCodeId: string) =>
    cabinetSchema.parse(
      (
        await call(owner, "post", "/building-groups/" + group.id + "/cabinets", {
          kind: "media",
          name: "UV",
          iwsCodeId,
        })
      ).body,
    );
  const a = await media(first);
  const b = await media(first);
  const c = await media(second);
  const add = async (id: string, deviceInstance: number) =>
    savedControllerSchema.parse(
      (await call(owner, "post", "/cabinets/" + id + "/controllers", { deviceInstance })).body,
    ).controller;
  expect((await add(a.id, 2_401_258)).letter).toBe("A");
  // Ein ungültiges Legacy-Schema fällt in TS und im SQL-Trigger gleichermassen auf FZAG zurück.
  await setScheme({ separator: 1, segments: ["plant"] });
  try {
    const prior = cabinetDetailSchema.parse((await call(owner, "get", "/cabinets/" + b.id)).body);
    expect(prior.controllerSuggestion).toMatchObject({
      letter: "B",
      deviceName: "D021_258_6500_BAA",
    });
  } finally {
    await setScheme(FZAG_NAMING_SCHEME);
  }
  const proposal = cabinetDetailSchema.parse(
    (await call(owner, "get", "/cabinets/" + b.id)).body,
  ).controllerSuggestion;
  expect(proposal).toMatchObject({ letter: "B", deviceName: "D021_258_6500_BAA" });
  for (const expected of [
    { letter: "A", deviceName: "D021_258_6500_AAA" },
    { letter: "B", deviceName: "D022_258_6500_BAA" },
  ]) {
    const stale = await call(owner, "post", "/cabinets/" + b.id + "/controllers", {
      deviceInstance: 2_402_258,
      expected,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "VERSION_CONFLICT" });
  }
  expect((await add(b.id, 2_402_258)).letter).toBe("B");
  expect((await add(c.id, 2_403_258)).letter).toBe("A");
  const attempt = await call(owner, "patch", "/cabinets/" + c.id, {
    name: c.name,
    iwsCodeId: first,
    roomNumber: null,
    remark: null,
    version: c.version,
  });
  expect(attempt.status).toBe(409);
  expect(attempt.body).toMatchObject({
    code: "PR-01",
    message: expect.stringContaining("Device Name"),
  });
  const unchanged = cabinetDetailSchema.parse((await call(owner, "get", "/cabinets/" + c.id)).body);
  expect(unchanged.controllers[0]?.deviceName).toBe("D022_258_6500_AAA");
  expect(unchanged.version).toBe(c.version);
});
