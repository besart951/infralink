import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import type { z } from "zod";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import { createdDeviceSchema, deviceDetailSchema } from "../../src/devices/field-device.schemas.ts";
import {
  actionResultSchema,
  commentListSchema,
  commentResultSchema,
  comparisonSchema,
  csvExportSchema,
  historySchema,
  reviewStateSchema,
  revisionListSchema,
} from "../../src/review/review.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness, JsonBody } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { master } from "../support/reference-master.ts";

/**
 * Prüfen, Freigeben und Abnehmen am Referenzprojekt 228 1111 00 (Pflichtenheft 2.4, 4.7): Statusübergänge,
 * Einreichen mit Prüfregeln, Abweichungen, Revisionen, Historie und Kommentare.
 */

let h: Harness;
let owner: TestAgent;
let otherOwner: TestAgent;
let ownerId = "";
let otherOwnerId = "";
let planner: TestAgent;
let contractor: TestAgent;
let reader: TestAgent;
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

async function detail(id: string) {
  return deviceDetailSchema.parse((await h.call(owner, "get", `/field-devices/${id}`)).body);
}

type Detail = z.infer<typeof deviceDetailSchema>;
type ObjectRow = Detail["objects"][number];

function addressOf(object: ObjectRow): string {
  return `${object.type}${String(object.address).padStart(2, "0")}`;
}

function valuesOfRow(object: ObjectRow): JsonBody {
  return {
    textFix: object.textFix,
    textIndividual: object.textIndividual,
    stateText: object.stateText,
    notificationClass: object.notificationClass,
    alarmDefinition: object.alarmDefinition,
    gmsVisible: object.gmsVisible,
    refObject: object.refObject,
    hwPoints: object.hwPoints,
    unit: object.unit,
    remark: object.remark,
    bmk: object.bmk,
    responsibility: object.responsibility,
    instanceNumber: object.instanceNumber,
  };
}

/**
 * Speicherbarer Stand aus dem Detail wie der Entwurf der Oberfläche (FA-554): alle Objekte mit ihren Werten, dazu
 * Änderungen am Gerät (`changes`) und pro Objektadresse (`objects`).
 */
function saveBody(
  current: Detail,
  changes: JsonBody,
  objects: { readonly [address: string]: JsonBody } = {},
): JsonBody {
  const rows = current.objects;
  const merged = (object: ObjectRow): JsonBody => ({
    ...valuesOfRow(object),
    ...objects[addressOf(object)],
  });
  return {
    version: current.device.version,
    position: current.device.position,
    textIndividual: current.device.textIndividual,
    roomNumber: current.device.roomNumber,
    bmk: current.device.bmk,
    responsibility: current.device.responsibility,
    enabledOptionals: current.device.enabledOptionals,
    placeholderValues: current.device.placeholderValues,
    specification: current.device.specification,
    objectValues: Object.fromEntries(
      rows.flatMap((object) =>
        object.origin === "template" ? [[addressOf(object), merged(object)]] : [],
      ),
    ),
    customObjects: rows.flatMap((object) =>
      object.origin === "custom"
        ? [{ type: object.type, address: object.address, ...merged(object) }]
        : [],
    ),
    ...changes,
  };
}

beforeAll(async () => {
  h = await startHarness();
  ownerId = await h.member("owner", "mte@fzag.example");
  otherOwnerId = await h.member("owner", "zweite-pruefung@fzag.example");
  otherOwner = await h.signIn("zweite-pruefung@fzag.example");
  const plannerId = await h.member("planner", "planer@planer.example");
  const contractorId = await h.member("contractor", "unternehmer@bau.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  contractor = await h.signIn("unternehmer@bau.example");
  const readerId = await h.member("planner", "leser@planer.example");
  await h.member("planner", "fremd@andere.example");
  reader = await h.signIn("leser@planer.example");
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
  await admin.query(
    "insert into project_member (tenant_id, project_id, user_id, access) values ($1, $2, $3, 'read-only')",
    [tenant, ids.project, readerId],
  );
}, 180_000);

afterAll(async () => {
  await h.stop();
});

async function state(agent: TestAgent) {
  return reviewStateSchema.parse(
    (await h.call(agent, "get", `/controllers/${ids.controllerB}/review`)).body,
  );
}

async function ipWarnings() {
  return (await state(planner)).findings.filter((finding) => finding.rule === "PR-11");
}

async function act(agent: TestAgent, action: string, extra: JsonBody = {}) {
  const current = await state(owner);
  return h.call(agent, "post", `/controllers/${ids.controllerB}/actions`, {
    action,
    version: current.controller.version,
    ...extra,
  });
}

const devices = { valve: "", temp: "" };
const revisions = { a: "", b: "" };
let ao01 = "";

describe("Prüfen, Freigeben, Abnehmen (M9)", () => {
  test("FA-207, PR-11: eine IP nur bei weiteren SPS im selben Mandanten einmal melden", async () => {
    const db = h.database.admin;
    const ip = "192.0.2.12";
    const other = h.database.tenantB;
    const group = await insertId(
      db,
      "insert into building_group (tenant_id, number, name) values ($1, 228, 'Fremde Gruppe')",
      [other],
    );
    const foreign = await insertId(
      db,
      "insert into control_cabinet (tenant_id, building_group_id, first_plant, name) values ($1, $2, 1111, 'Fremder Schrank')",
      [other, group],
    );
    const add = (tenant: string, cabinet: string, letter: string, device: number) =>
      insertId(
        db,
        "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance, ip_address) values ($1, $2, $3, $4, $5)",
        [tenant, cabinet, letter, device, ip],
      );
    await add(other, foreign, "B", 1_501_228);
    const extra: Array<string> = [];
    try {
      await db.query("update sps_controller set ip_address=$2 where id=$1", [ids.controllerB, ip]);
      expect(await ipWarnings()).toEqual([]);
      for (const [letter, instance] of [
        ["A", 1_500_228],
        ["C", 1_502_228],
      ] as const) {
        extra.push(await add(h.tenant, ids.cabinet, letter, instance));
      }
      expect(await ipWarnings()).toMatchObject([
        { severity: "warning", target: { controller: "BAA", field: "ipAddress" } },
      ]);
      await db.query(
        "update sps_controller set subnet_mask='255.255.255.0',gateway='192.0.2.1' where id=$1",
        [ids.controllerB],
      );
      expect(await ipWarnings()).toHaveLength(1);
      await db.query("update sps_controller set ip_address='192.0.2.81' where id=$1", [
        ids.controllerB,
      ]);
      expect(await ipWarnings()).toEqual([]);
    } finally {
      await db.query(
        "update sps_controller set ip_address='',subnet_mask='',gateway='' where id=$1",
        [ids.controllerB],
      );
      await db.query("delete from sps_controller where id=any($1::uuid[])", [extra]);
    }
  });

  test("FA-702, PR-10, PR-17: ohne IWS und Geräte bleibt das Einreichen mit fehlendem Kopf gesperrt", async () => {
    const db = h.database.admin;
    const code = (
      await db.query<{ iws_code_id: string }>(
        "select iws_code_id from control_cabinet where id=$1",
        [ids.cabinet],
      )
    ).rows[0]?.iws_code_id;
    expect(code).toBeTruthy();
    try {
      await db.query("update control_cabinet set iws_code_id=null where id=$1", [ids.cabinet]);
      await db.query(
        "update sps_controller set status='execution-phase-5', subnet_mask='255.0.255.0' where id=$1",
        [ids.controllerB],
      );
      const view = await state(contractor);
      expect(view.findings.filter((f) => f.rule === "PR-17")).toHaveLength(4);
      expect(view.findings.filter((f) => f.rule === "PR-10")).toMatchObject([
        { target: { controller: "BAA", field: "subnetMask" } },
      ]);
      expect((await act(contractor, "submit-phase-5")).status).toBe(422);
    } finally {
      await db.query("update control_cabinet set iws_code_id=$1 where id=$2", [code, ids.cabinet]);
      await db.query("update sps_controller set status='draft',subnet_mask='' where id=$1", [
        ids.controllerB,
      ]);
    }
  });

  test("Feldgeräte anlegen und eine Abweichung erzeugen (PR-18)", async () => {
    const valve = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "R01", position: 31 }),
    );
    expect(valve.status).toBe(201);
    devices.valve = createdDeviceSchema.parse(valve.body).id;
    const temp = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "Zul", apparatus: "Tem", templatePattern: "AaaTemNN" }),
    );
    expect(temp.status).toBe(201);
    devices.temp = createdDeviceSchema.parse(temp.body).id;
    const current = await detail(devices.valve);
    const saved = await h.call(
      planner,
      "put",
      `/field-devices/${devices.valve}`,
      saveBody(current, {}, { AO01: { gmsVisible: !current.objects[0]?.gmsVisible } }),
    );
    expect(saved.status).toBe(200);
    ao01 =
      (await detail(devices.valve)).objects.find((object) => addressOf(object) === "AO01")?.id ??
      "";
    expect(ao01).not.toBe("");
  });

  test("unzulässige Übergänge sind auch über die API unmöglich (FA-701)", async () => {
    const view = await state(planner);
    expect(view.controller.status).toBe("draft");
    expect(view.actions).toEqual(["submit-phase-3"]);
    expect((await act(planner, "accept")).body).toMatchObject({ code: "INVALID_TRANSITION" });
    expect((await act(contractor, "submit-phase-3")).status).toBe(403);
    const stale = await h.call(planner, "post", `/controllers/${ids.controllerB}/actions`, {
      action: "submit-phase-3",
      version: view.controller.version + 5,
    });
    expect(stale.body).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  test("Einreichen nur ohne blockierende Prüffehler (FA-702)", async () => {
    await h.database.admin.query("update field_device set room_number = null where id = $1", [
      devices.valve,
    ]);
    const blocked = await act(planner, "submit-phase-3");
    expect(blocked.status).toBe(422);
    expect(blocked.body).toMatchObject({ code: "RULES" });
    expect(JSON.stringify(blocked.body)).toContain("PR-16");
    // Offene ??? blockieren erst die Abnahme (PR-15), nicht Phase 3.
    expect(JSON.stringify(blocked.body)).not.toContain("PR-15");
    await h.database.admin.query("update field_device set room_number = '1-125' where id = $1", [
      devices.valve,
    ]);
    const submitted = await act(planner, "submit-phase-3");
    expect(submitted.status).toBe(200);
    expect(actionResultSchema.parse(submitted.body)).toMatchObject({
      status: "review-phase-3",
      revision: null,
    });
    // Zurückweisen und erneut einreichen (Pflichtenheft 2.4).
    expect(actionResultSchema.parse((await act(owner, "reject-phase-3")).body).status).toBe(
      "draft",
    );
    expect((await act(planner, "submit-phase-3")).status).toBe(200);
  });

  test("in Prüfung ist der Controller für alle gesperrt, auch Kopfdaten und Anlagen (Pflichtenheft 2.4)", async () => {
    const plants = await h.call(planner, "put", `/controllers/${ids.controllerB}/plants`, {
      version: 1,
      plantIds: [ids.plant2111],
    });
    expect(plants.status).toBe(403);
    expect(plants.body).toMatchObject({ code: "CONTROLLER_LOCKED" });
    const current = await detail(devices.valve);
    const edit = await h.call(
      planner,
      "put",
      `/field-devices/${devices.valve}`,
      saveBody(current, {}),
    );
    expect(edit.status).toBe(403);
  });

  test("PR-18, NFA-102 · Zusammenfassung und erste Seite für Lesende, unveränderte Freigabe nur im geprüften Stand", async () => {
    const path = `/controllers/${ids.controllerB}`;
    const all = (await state(reader)).deviations;
    expect(all.length).toBeGreaterThan(0);
    const summary = await h.call(reader, "get", path + "/review?summary=true");
    expect(summary.body).toMatchObject({
      deviations: [],
      deviationCounts: { total: all.length, open: all.filter((row) => !row.confirmed).length },
    });
    const page = await h.call(reader, "get", path + "/deviations?offset=0&limit=1&onlyOpen=true");
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ rows: [{ ...all[0], objectVersion: expect.any(Number) }] });
    expect(page.body.rows[0]).not.toHaveProperty("value");
    const later = await h.call(
      reader,
      "get",
      path + "/deviations?offset=" + all.length + "&limit=1",
    );
    expect(later.body).toMatchObject({ rows: [] });
    for (const invalid of ["offset=-1", "limit=0", "limit=201", "onlyOpen=nein", "offset=x"]) {
      expect((await h.call(reader, "get", path + "/deviations?" + invalid)).status).toBe(400);
    }
    const unversioned = await h.call(owner, "post", path + "/deviation-confirmations", {
      items: [{ objectId: ao01, field: "gmsVisible" }],
    });
    expect(unversioned.status).toBe(400);
    const stale = await h.call(owner, "post", path + "/deviation-confirmations", {
      items: [{ objectId: ao01, field: "gmsVisible", objectVersion: 999_999 }],
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await state(owner)).deviations).toEqual(all);
  });

  test("nicht bestätigte Abweichungen sind sichtbar; nur die Bauherrschaft bestätigt (PR-18)", async () => {
    const plannerView = await state(planner);
    expect(plannerView.canConfirm).toBe(false);
    const view = await state(owner);
    expect(view.canConfirm).toBe(true);
    const open = view.deviations.find((entry) => entry.objectId === ao01);
    expect(open).toMatchObject({ field: "gmsVisible", confirmed: false });
    if (!open) {
      throw Error("Offene Abweichung fehlt");
    }
    const items = [{ objectId: ao01, field: "gmsVisible", objectVersion: open.objectVersion }];
    expect(
      (
        await h.call(planner, "post", `/controllers/${ids.controllerB}/deviation-confirmations`, {
          items,
        })
      ).status,
    ).toBe(403);
    // PR-18 · Bei zwei gleichzeitigen Entscheiden bleibt die erste Bestätigung erhalten.
    const path = `/controllers/${ids.controllerB}/deviation-confirmations`;
    const [first, second] = await Promise.all([
      h.call(owner, "post", path, { items }),
      h.call(otherOwner, "post", path, { items }),
    ]);
    expect([first.status, second.status].toSorted((a, b) => a - b)).toEqual([200, 409]);
    const confirmed = first.status === 200 ? first : second;
    expect(confirmed.body).toEqual({ confirmed: 1 });
    const rejected = first.status === 200 ? second : first;
    expect(rejected.body).toMatchObject({ code: "VERSION_CONFLICT" });
    const snapshot = async () =>
      (
        await h.database.admin.query<{ actor: string; time: Date }>(
          "select confirmed_by as actor,confirmed_at as time from deviation_confirmation where tenant_id=$1 and bacnet_object_id=$2 and field='gmsVisible'",
          [h.tenant, ao01],
        )
      ).rows;
    const original = await snapshot();
    expect(original[0]?.actor).toBe(first.status === 200 ? ownerId : otherOwnerId);
    expect((await h.call(owner, "post", path, { items })).status).toBe(409);
    expect(await snapshot()).toEqual(original);
    const after = await state(owner);
    expect(after.deviations.find((entry) => entry.objectId === ao01)?.confirmed).toBe(true);
    const endpoint = `/controllers/${ids.controllerB}/deviations?limit=200`;
    const onlyOpen = await h.call(reader, "get", endpoint + "&onlyOpen=true");
    expect(onlyOpen.body).toMatchObject({
      counts: after.deviationCounts,
      rows: after.deviations.filter((row) => !row.confirmed),
    });
    const all = await h.call(reader, "get", endpoint + "&onlyOpen=false");
    expect(all.body).toMatchObject({ rows: after.deviations });
    const unknown = await h.call(
      owner,
      "post",
      `/controllers/${ids.controllerB}/deviation-confirmations`,
      { items: [{ objectId: ao01, field: "stateText", objectVersion: open.objectVersion }] },
    );
    expect(unknown.body).toMatchObject({ code: "UNKNOWN_DEVIATION" });
  });

  test("ohne Projektzugriff nichts sichtbar, Lesende kommentieren und schalten nicht (FA-104)", async () => {
    for (const path of [
      `/controllers/${ids.controllerB}/review`,
      `/controllers/${ids.controllerB}/deviations`,
      `/controllers/${ids.controllerB}/comments`,
      `/controllers/${ids.controllerB}/revisions`,
      `/controllers/${ids.controllerB}/history`,
      `/bacnet-objects/${ao01}/history`,
    ]) {
      expect((await h.call(outsider, "get", path)).status).toBe(404);
    }
    expect(
      (
        await h.call(outsider, "post", `/controllers/${ids.controllerB}/comments`, {
          text: "fremd",
        })
      ).status,
    ).toBe(404);
    const view = await state(reader);
    expect(view).toMatchObject({ canComment: false, canConfirm: false, canReadHistory: false });
    expect(view.actions).toEqual([]);
    expect(
      (await h.call(reader, "post", `/controllers/${ids.controllerB}/comments`, { text: "x" }))
        .status,
    ).toBe(403);
    expect((await act(reader, "release-phase-3")).status).toBe(403);
    // Historie nur mit Berechtigung: Planer mit Schreibzugriff ja, reine Leserechte nein (Pflichtenheft 7.2).
    expect((await h.call(planner, "get", `/bacnet-objects/${ao01}/history`)).status).toBe(200);
    expect((await h.call(reader, "get", `/bacnet-objects/${ao01}/history`)).status).toBe(403);
    expect((await h.call(reader, "get", `/controllers/${ids.controllerB}/history`)).status).toBe(
      403,
    );
  });

  test("Prüfer kommentiert ein Objekt, Ersteller sieht es offen (FA-705)", async () => {
    const created = await h.call(owner, "post", `/controllers/${ids.controllerB}/comments`, {
      bacnetObjectId: ao01,
      text: "GMS sichtbar bitte begründen.",
    });
    expect(created.status).toBe(201);
    const comment = commentResultSchema.parse(created.body);
    const list = commentListSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controllerB}/comments`)).body,
    );
    expect(list[0]).toMatchObject({
      status: "open",
      targetName: "B015_228_2111_BAA_R01Vtl31_AO01",
      fieldDeviceId: devices.valve,
    });
    expect((await state(planner)).openComments).toBe(1);
    const done = await h.call(planner, "patch", `/comments/${comment.id}`, {
      status: "done",
      version: comment.version,
    });
    expect(done.status).toBe(200);
    expect((await state(planner)).openComments).toBe(0);
    const foreign = await h.call(owner, "post", `/controllers/${ids.controllerB}/comments`, {
      bacnetObjectId: ao01,
      fieldDeviceId: devices.temp,
      text: "passt nicht",
    });
    expect(foreign.status).toBe(404);
  });

  test("Freigabe hält Rev. A fest; Abnahme erst ohne offene ??? (FA-703, T-08)", async () => {
    expect((await act(planner, "release-phase-3")).status).toBe(403);
    const released = actionResultSchema.parse((await act(owner, "release-phase-3")).body);
    expect(released.revision?.name).toBe("Rev. A Freigabe Phase 3");
    revisions.a = released.revision?.id ?? "";
    expect((await act(owner, "start-execution")).status).toBe(200);
    const blocked = await act(contractor, "submit-phase-5");
    expect(blocked.status).toBe(422);
    const text = JSON.stringify(blocked.body);
    expect(text).toContain("PR-15");
    expect(text).toContain("???");
    // Ausführungsdaten (Pflichtenheft 2.3): Platzhalterwert und Spezifikation für Geräte mit HW-Punkten (PR-17).
    const specification = { supplier: "Belimo", make: "Belimo", model: "LR24A" };
    const current = await detail(devices.temp);
    const filled = await h.call(
      contractor,
      "put",
      `/field-devices/${devices.temp}`,
      saveBody(current, {
        placeholderValues: { AI01: { alarmDefinition: ["30°C"] } },
        specification,
        bmk: "-B21",
      }),
    );
    expect(filled.status).toBe(200);
    const valve = await detail(devices.valve);
    const specified = await h.call(
      contractor,
      "put",
      `/field-devices/${devices.valve}`,
      saveBody(valve, { specification, bmk: "-Y31" }),
    );
    expect(specified.status).toBe(200);
    await h.database.admin.query(
      "update sps_controller set description = 'Klimazentrale', location = '1-125', ip_address = '10.1.2.3', subnet_mask = '255.255.255.0', gateway = '10.1.2.1' where id = $1",
      [ids.controllerB],
    );
    const submitted = await act(contractor, "submit-phase-5");
    expect(JSON.stringify(submitted.body)).toContain('"status":"review-phase-5"');
    const accepted = actionResultSchema.parse(
      (await act(owner, "accept", { revisionName: "Rev. B Abnahme Busgate" })).body,
    );
    expect(accepted).toMatchObject({
      status: "accepted",
      revision: { name: "Rev. B Abnahme Busgate" },
    });
    revisions.b = accepted.revision?.id ?? "";
  });

  test("Rev. A gegen Rev. B zeigt geänderte Objekte; Export ist reproduzierbar (FA-703, Pflichtenheft 6.5)", async () => {
    const comparison = comparisonSchema.parse(
      (await h.call(owner, "get", `/revisions/${revisions.a}/compare?to=${revisions.b}`)).body,
    );
    expect(comparison.added).toEqual([]);
    expect(comparison.removed).toEqual([]);
    expect(comparison.changed.map((entry) => entry.after.objectName)).toEqual([
      "B015_228_2111_BAA_ZulTem01_AI01",
    ]);
    const firstPage = await h.call(
      reader,
      "get",
      `/revisions/${revisions.a}/compare?to=${revisions.b}&offset=0&limit=1`,
    );
    expect(firstPage.body).toEqual(comparison);
    expect(comparison.changed[0]?.changes.map((change) => change.field)).toEqual([
      "alarmDefinition",
    ]);
    const againstCurrent = comparisonSchema.parse(
      (await h.call(owner, "get", `/revisions/${revisions.b}/compare`)).body,
    );
    expect(againstCurrent.to.id).toBeNull();
    expect(againstCurrent.changed).toEqual([]);
    const first = csvExportSchema.parse(
      (await h.call(owner, "get", `/revisions/${revisions.a}/export.csv`)).body,
    );
    const second = csvExportSchema.parse(
      (await h.call(owner, "get", `/revisions/${revisions.a}/export.csv`)).body,
    );
    expect(first.fileName).toBe("Rev. A Freigabe Phase 3.csv");
    expect(first.content).toBe(second.content);
    // Spalten wie B5 (Pflichtenheft 6.5): GA-Gerät, Object Name, Description …
    expect(first.content).toContain("\r\nBAA;B015_228_2111_BAA_R01Vtl31_AO01;Raum Ventil");
  });

  test("vollständige Änderungshistorie pro Objekt, Feldgerät und Controller (FA-704)", async () => {
    const object = historySchema.parse(
      (await h.call(owner, "get", `/bacnet-objects/${ao01}/history`)).body,
    );
    expect(object.entries.map((entry) => entry.operation)).toEqual(["update", "create"]);
    expect(Object.keys(object.entries[0]?.newValues ?? {})).toEqual(["gmsVisible"]);
    expect(object.entries[0]?.actorName).not.toBeNull();
    const device = historySchema.parse(
      (await h.call(owner, "get", `/field-devices/${devices.temp}/history`)).body,
    );
    expect(
      device.entries.some(
        (entry) => entry.newValues?.alarmDefinition === "Alarm = High_Limit = 30°C",
      ),
    ).toBe(true);
    const controller = historySchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/history`)).body,
    );
    const statuses = controller.entries
      .filter((entry) => entry.entity === "sps_controller")
      .map((entry) => entry.newValues?.status);
    expect(statuses).toEqual([
      "accepted",
      "review-phase-5",
      "execution-phase-5",
      "released-phase-3",
      "review-phase-3",
      "draft",
      "review-phase-3",
    ]);
    // Bestätigte Abweichungen sind nachvollziehbar (PR-18, FA-704).
    expect(controller.entries.some((entry) => entry.entity === "deviation_confirmation")).toBe(
      true,
    );
    expect(
      controller.entries.filter((entry) => entry.entity === "controller_revision"),
    ).toHaveLength(2);
    expect(controller.entries.some((entry) => entry.entity === "comment")).toBe(true);
    expect(controller.entries.some((entry) => entry.entity === "field_device")).toBe(true);
  });

  test("Revision öffnen nur durch die Bauherrschaft; Vergleich zeigt hinzugefügte und entfernte Objekte (Pflichtenheft 2.4, FA-703)", async () => {
    expect((await act(planner, "reopen-to-execution")).status).toBe(403);
    expect(actionResultSchema.parse((await act(owner, "reopen-to-execution")).body).status).toBe(
      "execution-phase-5",
    );
    const temp = await detail(devices.temp);
    expect(
      (
        await h.call(
          owner,
          "delete",
          `/field-devices/${devices.temp}?version=${temp.device.version}`,
        )
      ).status,
    ).toBe(204);
    const added = await h.call(
      owner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "R01", position: 32 }),
    );
    expect(added.status).toBe(201);
    const comparison = comparisonSchema.parse(
      (await h.call(owner, "get", `/revisions/${revisions.b}/compare`)).body,
    );
    expect(comparison.added.map((object) => object.objectName)).toEqual([
      "B015_228_2111_BAA_R01Vtl32_AO01",
    ]);
    expect(comparison.removed.map((object) => object.objectName)).toEqual([
      "B015_228_2111_BAA_ZulTem01_AI01",
    ]);
    // FA-703, NFA-102 · Alle drei Gruppen teilen sich eine Seitengrenze.
    const url = `/revisions/${revisions.b}/compare`;
    const totals = {
      added: comparison.added.length,
      removed: comparison.removed.length,
      changed: comparison.changed.length,
    };
    const first = await h.call(reader, "get", url + "?limit=1&offset=0");
    expect(first.body).toMatchObject({ totals, added: comparison.added, removed: [], changed: [] });
    const second = await h.call(reader, "get", url + "?limit=1&offset=1");
    expect(second.body).toMatchObject({
      totals,
      added: [],
      removed: comparison.removed,
      changed: [],
    });
    for (const invalid of ["limit=0", "limit=201", "offset=-1", "offset=1.5"]) {
      expect((await h.call(reader, "get", url + "?" + invalid)).status).toBe(400);
    }
    expect((await h.call(outsider, "get", url + "?limit=1")).status).toBe(404);
    // Ein gelöschtes Feldgerät bleibt in der Historie des Controllers, mit Vorlage und Anzahl Objekte (FA-513, FA-704).
    const history = historySchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/history`)).body,
    );
    expect(
      history.entries.find(
        (entry) => entry.entity === "field_device" && entry.operation === "delete",
      )?.oldValues,
    ).toMatchObject({ template: "AaaTemNN" });
  });

  test("nach Abnahme und Abschluss bleibt die Revision in der globalen Struktur, auch für ein neues Projekt (FA-303)", async () => {
    const admin = h.database.admin;
    const project = await admin.query<{ version: number }>(
      "select version from project where id = $1",
      [ids.project],
    );
    const closed = await h.call(owner, "post", `/projects/${ids.project}/close`, {
      version: project.rows[0]?.version ?? 0,
    });
    expect(closed.status).toBe(200);
    // Abgeschlossenes Projekt: der Planer sieht den Schrank nicht mehr (FA-302), der Bauherr schon.
    expect((await h.call(planner, "get", `/controllers/${ids.controllerB}/revisions`)).status).toBe(
      404,
    );
    const names = (agent: TestAgent) =>
      h
        .call(agent, "get", `/controllers/${ids.controllerB}/revisions`)
        .then((response) => revisionListSchema.parse(response.body).map((entry) => entry.name));
    expect(await names(owner)).toContain("Rev. B Abnahme Busgate");
    // Ein Folgeprojekt mit demselben Schrank arbeitet auf dem abgenommenen Stand.
    const next = await insertId(
      admin,
      "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate Umbau', '2027-01-01', '2027-12-31')",
      [h.tenant],
    );
    await admin.query(
      "insert into project_control_cabinet (tenant_id, project_id, control_cabinet_id) values ($1, $2, $3)",
      [h.tenant, next, ids.cabinet],
    );
    await admin.query(
      `insert into project_member (tenant_id, project_id, user_id, access)
         select $1, $2, user_id, 'edit' from project_member where project_id = $3 and access = 'edit'`,
      [h.tenant, next, ids.project],
    );
    expect(await names(planner)).toContain("Rev. B Abnahme Busgate");
  });
});
