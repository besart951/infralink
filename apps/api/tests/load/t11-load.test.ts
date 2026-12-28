import type { B5Controller, B5Device, B5Object, ServerMessage } from "@infralink/domain";
import { b5ControllerRows, b5SheetName } from "@infralink/domain";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import WebSocket from "ws";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import {
  createdDeviceSchema,
  deviceListSchema,
  objectPageSchema,
} from "../../src/devices/field-device.schemas.ts";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import { writeWorkbook } from "../../src/exports/workbook.ts";
import { b5ImportReportSchema } from "../../src/imports/imports.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness, JsonBody } from "../support/harness.ts";
import { startHarness, WEB_ORIGIN } from "../support/harness.ts";
import { checkObjectTimes } from "../support/nfa102.ts";
import { master } from "../support/reference-master.ts";

/**
 * Lasttest T-11 (Pflichtenheft 8.1, NFA-101 bis NFA-106): synthetisches Projekt mit über 100'000 BACnet-Objekten
 * an 150 SPS-Controllern in 15 Schaltschränken. Gemessen wird über die echte API wie im Betrieb; jede Messung
 * nach einem ersten, ungemessenen Aufruf, damit der Kaltstart von Node und PostgreSQL nicht mitzählt.
 */

const CABINETS = 15;
const CONTROLLERS_PER_CABINET = 10;
/** Grosser Controller für NFA-102: 2'000 Feldgeräte mit je 10 Objekten. */
const BIG_DEVICES = 2000;
/** Übrige 149 Controller: je 54 Feldgeräte mit 10 Objekten, zusammen über 100'000 Objekte. */
const OTHER_DEVICES = 54;
const OBJECTS_PER_DEVICE = 10;

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
let project = "";
const ids = { bigController: "", bigPlant: "", template: "" };

async function publish() {
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(false), "Master V2.2.3")).body,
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

function valveBody(values: JsonBody): JsonBody {
  return {
    plantId: ids.bigPlant,
    systemPart: "R03",
    apparatus: "Vtl",
    templatePattern: "AaaVtlNN",
    ...values,
  };
}

/** Dauer einer Anfrage in Millisekunden, nach einem ungemessenen Aufwärmaufruf. */
async function timed(agent: TestAgent, path: string, warm = true) {
  if (warm) {
    await h.call(agent, "get", path);
  }
  const started = performance.now();
  const response = await h.call(agent, "get", path);
  expect(response.status).toBe(200);
  return { body: response.body, ms: performance.now() - started };
}

beforeAll(async () => {
  h = await startHarness();
  await h.member("owner", "mte@fzag.example");
  const plannerId = await h.member("planner", "planer@planer.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  await publish();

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
  project = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Lasttest', '2026-01-01', '2099-12-31')",
    [tenant],
  );
  await admin.query(
    "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'edit')",
    [tenant, project, plannerId],
  );
  // 15 Schaltschränke 228 1101 00 … 228 1115 00, je eine Anlage 2111 … 2125 (B4-Bereich 2111-2299) mit Raum R03 und 10 Controllern A … J.
  await admin.query(
    `with cabinets as (
       insert into control_cabinet (tenant_id, building_group_id, first_plant, name, iws_code_id)
       select $1, $2, 1100 + n, 'Schaltschrank ' || n, $3 from generate_series(1, $4) n
       returning id, first_plant
     ), plants as (
       insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name)
       select $1, $2, id, first_plant + 1010, 'Raumautomation' from cabinets
       returning id, control_cabinet_id
     ), rooms as (
       insert into room (tenant_id, plant_id, kind, index, room_number, name)
       select $1, id, 'R', 3, '1-146', 'Raum' from plants
     ), linked as (
       insert into project_control_cabinet (tenant_id, project_id, control_cabinet_id)
       select $1, $5, id from cabinets
     )
     insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance)
     select $1, c.id, chr(64 + l), 1500000 + c.first_plant * 100 + l
     from cabinets c, generate_series(1, $6) l`,
    [tenant, group, iws, CABINETS, project, CONTROLLERS_PER_CABINET],
  );
  await admin.query(
    `insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id)
     select c.tenant_id, c.id, p.id, c.control_cabinet_id
     from sps_controller c join plant p on p.control_cabinet_id = c.control_cabinet_id
     where c.tenant_id = $1`,
    [tenant],
  );
  const big = await admin.query<{ controller: string; plant: string }>(
    `select c.id as controller, p.id as plant from sps_controller c
       join control_cabinet k on k.id = c.control_cabinet_id
       join plant p on p.control_cabinet_id = k.id
     where c.tenant_id = $1 and k.first_plant = 1101 and c.letter = 'A'`,
    [tenant],
  );
  ids.bigController = big.rows[0]?.controller ?? "";
  ids.bigPlant = big.rows[0]?.plant ?? "";
  // Ein echtes Ventil aus der Vorlage; alle weiteren Feldgeräte erhalten dessen Katalogstand.
  const created = await h.call(
    planner,
    "post",
    `/controllers/${ids.bigController}/field-devices`,
    valveBody({ position: 1 }),
  );
  expect(created.status).toBe(201);
  ids.template = createdDeviceSchema.parse(created.body).id;
  await admin.query(
    `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position, catalog_version_id, template_pattern, template_version)
     select t.tenant_id, c.id, cp.plant_id, 'A' || lpad((n / 99)::text, 2, '0'), 'Vtl', n % 99 + 1,
            t.catalog_version_id, t.template_pattern, t.template_version
     from field_device t, sps_controller c join controller_plant cp on cp.controller_id = c.id,
          generate_series(0, (case when c.id = $2 then $3::int else $4::int end) - 1) n
     where t.id = $1`,
    [ids.template, ids.bigController, BIG_DEVICES, OTHER_DEVICES],
  );
  await admin.query(
    `insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description, text_fix)
     select fd.tenant_id, fd.id, fd.controller_id, 'AI', a,
            'B015_228_' || p.code || '_' || c.letter || 'AA_' || fd.system_part || 'Vtl' || lpad(fd.position::text, 2, '0')
              || '_AI' || lpad(a::text, 2, '0'),
            'Anlageteil Ventil Messwert ' || a, 'Messwert ' || a
     from field_device fd join sps_controller c on c.id = fd.controller_id join plant p on p.id = fd.plant_id,
          generate_series(1, $2::int) a
     where fd.tenant_id = $1 and fd.system_part like 'A%'`,
    [tenant, OBJECTS_PER_DEVICE],
  );
  await admin.query("analyze");
}, 300_000);

afterAll(async () => {
  await h.stop();
});

describe("Lasttest mit synthetischem Projekt (T-11)", () => {
  test("NFA-101: über 100'000 BACnet-Objekte an 150 Controllern in einem Projekt", async ({
    annotate,
  }) => {
    const size = await h.database.admin.query<{ objects: string; controllers: string }>(
      `select count(distinct o.id) as objects, count(distinct c.id) as controllers
       from project_control_cabinet pc
         join sps_controller c on c.control_cabinet_id = pc.control_cabinet_id
         left join bacnet_object o on o.controller_id = c.id
       where pc.project_id = $1`,
      [project],
    );
    await annotate(
      `NFA-101 Bestand: ${Number(size.rows[0]?.controllers)} Controller, ${Number(size.rows[0]?.objects)} Objekte`,
    );
    expect(Number(size.rows[0]?.objects)).toBeGreaterThan(100_000);
    expect(Number(size.rows[0]?.controllers)).toBe(CABINETS * CONTROLLERS_PER_CABINET);
  });

  test("NFA-102: Objektliste eines Controllers mit 20'000 Objekten laden, filtern, suchen unter 1 s", async () => {
    const path = `/controllers/${ids.bigController}/objects`;
    const firstPage = await timed(planner, `${path}?limit=500`);
    const search = await timed(planner, `${path}?q=A17Vtl&type=AI&limit=500`);
    // Zusätzlich zu den 20'000 erzeugten Objekten gibt es das Vorlagenventil.
    const total = objectPageSchema.parse(firstPage.body).total;
    expect(total).toBeGreaterThan(20_000);
    // FA-552: Bei der Suche zeigt die Weboberfläche die Treffer je zusätzlichem Filter.
    const [filtered, deviations, errors] = await Promise.all([
      timed(planner, `${path}?q=A17Vtl&type=AI&limit=100`, false),
      timed(planner, `${path}?q=A17Vtl&type=AI&deviation=true&limit=1`, false),
      timed(planner, `${path}?q=A17Vtl&type=AI&errors=true&limit=1`, false),
    ]);
    expect(objectPageSchema.parse(filtered.body).total).toBe(990);
    // Alle 99 Geräte haben je 10 Objekte mit fehlender B4-Kombination A17 + Vtl (PR-06).
    // Die Testobjekte sind ohne eigene Werte oder Abweichungen gespeichert.
    expect(objectPageSchema.parse(deviations.body)).toEqual({ total: 0, rows: [] });
    const errorPage = objectPageSchema.parse(errors.body);
    expect(errorPage.total).toBe(990);
    expect(errorPage.rows).toHaveLength(1);
    expect(errorPage.rows[0]?.objectName).toMatch(/_A17Vtl01_AI01$/);
    checkObjectTimes("T-11", { filtered, deviations, errors });
    const fullPage = await timed(planner, `${path}?offset=19500&limit=500`);
    const lastOffset = Math.floor((total - 1) / 500) * 500;
    const lastPage = await timed(planner, `${path}?offset=${lastOffset}&limit=500`);
    const list = await timed(planner, `/controllers/${ids.bigController}/field-devices`);
    expect(objectPageSchema.parse(search.body).total).toBe(990);
    expect(objectPageSchema.parse(fullPage.body).rows).toHaveLength(500);
    expect(objectPageSchema.parse(lastPage.body).rows).toHaveLength(total - lastOffset);
    expect(deviceListSchema.parse(list.body).devices).toHaveLength(BIG_DEVICES + 1);
    checkObjectTimes("T-11", { firstPage, search, fullPage, lastPage, list });
  });

  test("NFA-103: Feldgerät aus Vorlage anlegen inklusive Prüfregeln unter 2 s", async ({
    annotate,
  }) => {
    const path = `/controllers/${ids.bigController}/field-devices`;
    expect((await h.call(planner, "post", path, valveBody({ position: 2 }))).status).toBe(201);
    const started = performance.now();
    const created = await h.call(planner, "post", path, valveBody({ position: 3 }));
    const ms = performance.now() - started;
    expect(created.status).toBe(201);
    await annotate(`NFA-103 Anlegen: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(2000);
  });

  describe("B5 mit 2'000 Objekten", () => {
    let importedCabinet: string;
    let importMs: number;

    beforeAll(async () => {
      const body = await importWorkbook();
      const started = performance.now();
      const preview = await h.upload(owner, `/projects/${project}/imports/b5/preview`, body);
      expect(preview.status).toBe(200);
      const report = b5ImportReportSchema.parse(preview.body);
      expect(report.blockers).toEqual([]);
      const applied = await h.upload(
        owner,
        `/projects/${project}/imports/b5?checksum=${report.checksum}`,
        body,
      );
      importMs = performance.now() - started;
      expect(applied.status).toBe(200);
      expect(b5ImportReportSchema.parse(applied.body).applied).toMatchObject({
        devices: IMPORT_DEVICES,
        skipped: [],
      });
      const cabinet = await h.database.admin.query<{ id: string; objects: string }>(
        `select k.id, count(o.id) as objects from control_cabinet k
         left join sps_controller c on c.control_cabinet_id = k.id
         left join bacnet_object o on o.controller_id = c.id
       where k.tenant_id = $1 and k.first_plant = 1191 group by k.id`,
        [h.tenant],
      );
      const row = cabinet.rows[0];
      if (!row) {
        throw new Error("B5-Import ohne Schaltschrank 1191");
      }
      expect(Number(row.objects)).toBe(IMPORT_DEVICES * 2);
      importedCabinet = row.id;
    }, 120_000);

    test("NFA-105: B5-Import eines Schaltschranks mit 2'000 Objekten inklusive Prüfbericht unter 60 s", async ({
      annotate,
    }) => {
      await annotate(`NFA-105 Import: ${Math.round(importMs)} ms`);
      expect(importMs).toBeLessThan(60_000);
    });

    test("NFA-104: B5-Export eines Schaltschranks mit 2'000 Objekten als Hintergrundauftrag unter 30 s", async ({
      annotate,
    }) => {
      const started = performance.now();
      const requested = await h.call(planner, "post", `/cabinets/${importedCabinet}/exports`, {
        kind: "b5-xlsx",
      });
      expect(requested.status).toBe(201);
      const id = exportJobSchema.parse(requested.body).id;
      const progress: Array<number> = [];
      for (;;) {
        const job = exportJobSchema.parse(
          (await h.call(planner, "get", `/export-jobs/${id}`)).body,
        );
        progress.push(job.progress);
        if (job.status === "done" || job.status === "failed") {
          expect(job.status).toBe("done");
          break;
        }
        expect(performance.now() - started).toBeLessThan(30_000);
        await new Promise((resolve) => {
          setTimeout(resolve, 100);
        });
      }
      const exportMs = performance.now() - started;
      await annotate(`NFA-104 Export: ${Math.round(exportMs)} ms`);
      expect(exportMs).toBeLessThan(30_000);
      expect(progress.at(-1)).toBe(100);
    }, 60_000);
  });

  test("NFA-106: Sperranzeige bei einer anderen Sitzung unter 1 s nach dem Fokus", async ({
    annotate,
  }) => {
    const a = await connect("mte@fzag.example");
    const b = await connect("planer@planer.example");
    try {
      await Promise.all([a.waitFor(isReady), b.waitFor(isReady)]);
      const started = performance.now();
      a.send({ type: "lock", fieldDeviceId: ids.template });
      await b.waitFor(lockEventFor(ids.template));
      const ms = performance.now() - started;
      await annotate(`NFA-106 Sperranzeige: ${ms.toFixed(1)} ms`);
      expect(ms).toBeLessThan(1000);
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  });
});

/** Neuer Schaltschrank 228 1191 00: Controller AAA, Anlage 2191, 1'000 Ventile mit je 2 Objekten. */
const IMPORT_DEVICES = 1000;
const CHANGED = new Date("2023-06-15T08:42:59.000Z");

function b5Object(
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

function importValve(index: number): B5Device {
  const room = Math.floor(index / 99) + 1;
  const position = (index % 99) + 1;
  const systemPart = `R${String(room).padStart(2, "0")}`;
  const roomNumber = `1-${100 + room}`;
  const name = `B015_228_2191_AAA_${systemPart}Vtl${String(position).padStart(2, "0")}`;
  return {
    name,
    systemPart,
    apparatus: "Vtl",
    systemPartText: "Raum",
    apparatusText: "Ventil",
    position,
    textIndividual: roomNumber,
    responsibility: "P",
    bmk: undefined,
    specification: {},
    changedAt: CHANGED,
    changedBy: "SPAU0027",
    objects: [
      b5Object({
        objectName: `${name}_AI01`,
        description: `Raum Ventil ${roomNumber} Rueckmeldung`,
        type: "AI",
        address: 1,
        textIndividual: roomNumber,
        textFix: "Rueckmeldung",
        hwPoints: { AI: 1 },
        unit: "%",
      }),
      b5Object({
        objectName: `${name}_AO01`,
        description: `Raum Ventil ${roomNumber} Stellsignal`,
        type: "AO",
        address: 1,
        textIndividual: roomNumber,
        textFix: "Stellsignal",
        hwPoints: { AO: 1 },
        unit: "V",
      }),
    ],
  };
}

async function importWorkbook(): Promise<Buffer> {
  const controller: B5Controller = {
    gaDevice: "AAA",
    cabinetNumber: "228_1191_00",
    deviceName: "B015_228_1191_AAA",
    deviceInstance: 1_590_228,
    description: "Schaltschrank Lasttest",
    location: "B15 1-190",
    ipAddress: "10.14.147.190",
    subnetMask: "255.255.255.0",
    gateway: "10.14.147.254",
    iws: "B015",
    buildingGroup: 228,
    firstPlant: 1191,
    plants: [
      {
        code: 2191,
        name: "Raumautomation Lasttest",
        devices: Array.from({ length: IMPORT_DEVICES }, (_, index) => importValve(index)),
      },
    ],
  };
  return writeWorkbook([
    { name: b5SheetName("AAA"), rows: b5ControllerRows(controller), controller: true },
  ]);
}

/** Live-Verbindung wie in tests/realtime (ADR 0004). */
type Client = {
  send(message: { readonly type: "lock"; readonly fieldDeviceId: string }): void;
  waitFor<T extends ServerMessage>(match: (message: ServerMessage) => message is T): Promise<T>;
  close(): Promise<void>;
};

function isMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value;
}

const isReady = (message: ServerMessage): message is Extract<ServerMessage, { type: "ready" }> =>
  message.type === "ready";

function lockEventFor(fieldDeviceId: string) {
  return (message: ServerMessage): message is Extract<ServerMessage, { type: "event" }> =>
    message.type === "event" &&
    message.event.entity === "field_device_lock" &&
    message.event.entityId === fieldDeviceId;
}

function connect(email: string): Promise<Client> {
  const socket = new WebSocket(`ws://${h.baseUrl}/realtime?tenant=${h.tenant}`, {
    headers: { origin: WEB_ORIGIN, cookie: h.cookieOf(email) },
  });
  const messages: Array<ServerMessage> = [];
  const waiters: Array<() => void> = [];
  socket.on("message", (data) => {
    const value: unknown = JSON.parse(String(data));
    if (isMessage(value)) {
      messages.push(value);
      for (const wake of waiters.splice(0)) {
        wake();
      }
    }
  });
  const client: Client = {
    send: (message) => socket.send(JSON.stringify(message)),
    waitFor: async (match) => {
      const deadline = Date.now() + 2000;
      for (;;) {
        const found = messages.find(match);
        if (found !== undefined) {
          return found;
        }
        const left = deadline - Date.now();
        if (left <= 0) {
          throw new Error(`Nachricht nicht innert 2 s: ${JSON.stringify(messages)}`);
        }
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
          setTimeout(resolve, left);
        });
      }
    },
    close: () =>
      new Promise((resolve) => {
        socket.once("close", () => resolve());
        socket.close();
      }),
  };
  return new Promise((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) =>
      reject(new Error(`HTTP ${response.statusCode}`)),
    );
    socket.once("error", reject);
    socket.once("message", () => resolve(client));
  });
}
