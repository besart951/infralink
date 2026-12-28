import {
  cabinetDetailSchema,
  mstpSchema,
  roomSchema,
} from "../../src/structure/structure.schemas.ts";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import {
  saveDeviceBody,
  createdDeviceSchema,
  deviceDetailSchema,
  deviceListSchema,
  deviceOptionsSchema,
  objectPageSchema,
  previewSchema,
} from "../../src/devices/field-device.schemas.ts";
import { inTenantTransaction } from "../../src/db/tenant-transactions.ts";
import { FieldDeviceRepository } from "../../src/devices/field-device.repository.ts";
import { CountsRepository } from "../../src/structure/counts.repository.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness, JsonBody } from "../support/harness.ts";
import { startHarness } from "../support/harness.ts";
import { checkObjectTimes } from "../support/nfa102.ts";
import { referenceController } from "../support/reference-controller.ts";
import { master } from "../support/reference-master.ts";

/**
 * Feldgeräte am Referenzprojekt 228 1111 00 (Pflichtenheft 4.5, 4.6, T-04): Controller B steuert Anlage 2111 mit
 * den Räumen R01–R03; Vorlagen AaaVtlNN und AaaTemNN aus einer nachgebauten Mastervorlage.
 */

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
let contractor: TestAgent;
const ids = {
  owner: "",
  controllerB: "",
  plant2111: "",
  project: "",
  device: "",
  valve32: "",
  cabinet: "",
  catalog: "",
};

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
  ids.owner = await h.member("owner", "mte@fzag.example");
  const plannerId = await h.member("planner", "planer@planer.example");
  const contractorId = await h.member("contractor", "unternehmer@bau.example");
  owner = await h.signIn("mte@fzag.example");
  planner = await h.signIn("planer@planer.example");
  contractor = await h.signIn("unternehmer@bau.example");
  ids.catalog = (await publish("Master V2.2.3", false)).id;

  const admin = h.database.admin;
  const tenant = h.tenant;
  Object.assign(ids, await referenceController(h));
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

describe("Feldgerät aus Vorlage anlegen (FA-501 bis FA-503, T-04)", () => {
  test("Stufen zeigen nur, was B4 erlaubt; Position nach R01Vtl31 ist 32", async () => {
    const base = deviceOptionsSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controllerB}/field-device-options`)).body,
    );
    expect(base.plants.map((plant) => plant.code)).toEqual([2111]);
    const plantStage = deviceOptionsSchema.parse(
      (
        await h.call(
          planner,
          "get",
          `/controllers/${ids.controllerB}/field-device-options?plantId=${ids.plant2111}`,
        )
      ).body,
    );
    expect(plantStage.systemParts).toEqual([
      { code: "R01", name: "Raum" },
      { code: "Zul", name: "Zuluft" },
    ]);
    expect(plantStage.rooms.map((room) => room.code)).toEqual(["R01", "R02", "R03"]);
    const first = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "R01", position: 31 }),
    );
    expect(first.status).toBe(201);
    const full = deviceOptionsSchema.parse(
      (
        await h.call(
          planner,
          "get",
          `/controllers/${ids.controllerB}/field-device-options?plantId=${ids.plant2111}&systemPart=R03&apparatus=Vtl`,
        )
      ).body,
    );
    expect(full.apparatus).toEqual([{ code: "Vtl", name: "Ventil" }]);
    expect(full.templates).toMatchObject([
      { pattern: "AaaVtlNN", objectCount: 1, optionalCount: 1 },
    ]);
    expect(full.position).toBe(32);
  });

  test("Vorschau und Anlegen: B015_228_2111_BAA_R03Vtl32_AO01 mit Raum-Nr. des Raums", async () => {
    const preview = previewSchema.parse(
      (
        await h.call(
          planner,
          "post",
          `/controllers/${ids.controllerB}/field-devices/preview`,
          body({ textIndividual: "1-146" }),
        )
      ).body,
    );
    expect(preview).toMatchObject({
      fieldDeviceName: "B015_228_2111_BAA_R03Vtl32",
      position: 32,
      b4: "ok",
      objects: [
        {
          objectName: "B015_228_2111_BAA_R03Vtl32_AO01",
          description: "Raum Ventil 1-146 Stellsignal",
          hwPoints: { AO: 1 },
        },
      ],
      optionals: [{ address: "AI01", group: "(Optional Rueckmeldung)" }],
    });
    const started = performance.now();
    const created = createdDeviceSchema.parse(
      (
        await h.call(
          planner,
          "post",
          `/controllers/${ids.controllerB}/field-devices`,
          body({ textIndividual: "1-146" }),
        )
      ).body,
    );
    // NFA-103: Anlegen inklusive Prüfregeln unter 2 s.
    expect(performance.now() - started).toBeLessThan(2000);
    ids.valve32 = created.id;
    const current = await detail(created.id);
    expect(current.device).toMatchObject({
      name: "B015_228_2111_BAA_R03Vtl32",
      roomNumber: "1-146",
      templateVersion: 1,
    });
    // Nur Hinweise für spätere Phasen (z. B. PR-17 Spezifikation), nichts, was das Speichern blockiert.
    expect(current.findings.filter((finding) => finding.severity === "blocks-save")).toEqual([]);
  });

  test("T-06, PR-01: identischer Gerätename liefert den bestehenden Namen und lässt das erste Gerät unverändert", async () => {
    const first = await detail(ids.valve32);
    const duplicate = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ position: 32, textIndividual: "Zweites Ventil" }),
    );
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({
      code: "DUPLICATE",
      message: expect.stringContaining(first.device.name),
      findings: [
        expect.objectContaining({
          rule: "PR-01",
          severity: "blocks-save",
          target: { fieldDevice: first.device.name, field: "position" },
        }),
      ],
    });
    expect(duplicate.body).toMatchObject({ message: expect.stringContaining("PR-01") });
    expect(await detail(ids.valve32)).toEqual(first);
  });

  test("fehlende Kombination ist PR-06; mit offenem B4-Antrag wartet das Gerät auf Freigabe (FA-406)", async () => {
    const missing = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "Zul", apparatus: "Sol", templatePattern: "AaaVtlNN" }),
    );
    expect(missing.body).toMatchObject({ code: "TEMPLATE_MISMATCH" });
    // Platzhalterwerte sind Ausführungsdaten: der Planer darf sie nicht setzen (Pflichtenheft 2.3).
    const plannerFill = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({
        systemPart: "Zul",
        apparatus: "Tem",
        templatePattern: "AaaTemNN",
        placeholderValues: { AI01: { alarmDefinition: ["30°C"] } },
      }),
    );
    expect(plannerFill.status).toBe(403);
    const zulTem = await h.call(
      owner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({
        systemPart: "Zul",
        apparatus: "Tem",
        templatePattern: "AaaTemNN",
        placeholderValues: { AI01: { alarmDefinition: ["30°C"] } },
      }),
    );
    expect(zulTem.status).toBe(201);
    const room = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: "R07" }),
    );
    expect(room.body).toMatchObject({ code: "ROOM_MISSING" });
  });
});

describe("Bearbeiten, Abweichungen, eigene Objekte (FA-504 bis FA-512)", () => {
  test("Option, Überschreiben, Platzhalter und eigenes Objekt speichern; Vorlagenwert bleibt sichtbar", async () => {
    const current = await detail(ids.valve32);
    const saved = await h.call(
      planner,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(
        current,
        {
          enabledOptionals: ["AI01"],
          customObjects: [{ type: "BV", address: 5, textFix: "Sperre" }],
        },
        { AO01: { textFix: "Stellsignal Heizen", gmsVisible: false } },
      ),
    );
    expect(saved.status).toBe(200);
    const after = await detail(ids.valve32);
    expect(
      after.objects.map((object) => [object.objectName, object.overrides, object.origin]),
    ).toEqual([
      ["B015_228_2111_BAA_R03Vtl32_AI01", [], "template"],
      ["B015_228_2111_BAA_R03Vtl32_AO01", ["textFix", "gmsVisible"], "template"],
      ["B015_228_2111_BAA_R03Vtl32_BV05", [], "custom"],
    ]);
    expect(after.templateValues).toEqual({ AO01: { textFix: "Stellsignal", gmsVisible: true } });
    expect(after.findings.map((finding) => finding.rule)).toContain("PR-18");
    const stale = await h.call(
      planner,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(current, {}),
    );
    expect(stale.body).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  test("Liste mit Zählern; Objektliste filtert nach Abweichung, Typ und Suche (FA-552, FA-553)", async () => {
    const list = deviceListSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controllerB}/field-devices`)).body,
    );
    expect(list.devices.map((device) => [device.name, device.deviationCount])).toEqual([
      ["B015_228_2111_BAA_R01Vtl31", 0],
      ["B015_228_2111_BAA_R03Vtl32", 2],
      ["B015_228_2111_BAA_ZulTem01", 0],
    ]);
    expect(list.counters.types).toMatchObject({ AO: 2, AI: 2, BV: 1 });
    expect(list.counters.hw).toMatchObject({ AO: 2, AI: 2 });
    expect(list.canEdit).toEqual(["structure", "p-object", "u-object"]);
    const deviations = objectPageSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controllerB}/objects?deviation=true`)).body,
    );
    expect(deviations.rows.map((object) => object.objectName)).toEqual([
      "B015_228_2111_BAA_R03Vtl32_AO01",
      "B015_228_2111_BAA_R03Vtl32_BV05",
    ]);
    const combined = `/controllers/${ids.controllerB}/objects?deviation=true&type=AO&q=R03Vtl32&plantId=${ids.plant2111}`;
    const one = objectPageSchema.parse((await h.call(planner, "get", combined)).body);
    expect(one.total).toBe(1);
    // Der letzte Treffer kann während des Blätterns wegfallen (NFA-102).
    expect(
      objectPageSchema.parse((await h.call(planner, "get", combined + "&offset=1")).body),
    ).toEqual({ total: 1, rows: [] });
    const role = one.rows[0]?.responsibility;
    const selected = combined + "&responsibility=" + role;
    expect(objectPageSchema.parse((await h.call(planner, "get", selected)).body).total).toBe(1);
    expect(
      objectPageSchema.parse(
        (await h.call(planner, "get", combined + "&responsibility=" + (role === "P" ? "U" : "P")))
          .body,
      ).total,
    ).toBe(0);
    const search = objectPageSchema.parse(
      (await h.call(planner, "get", `/controllers/${ids.controllerB}/objects?type=AI&q=Zul`)).body,
    );
    expect(search).toMatchObject({
      total: 1,
      rows: [
        {
          objectName: "B015_228_2111_BAA_ZulTem01_AI01",
          alarmDefinition: "Alarm = High_Limit = 30°C",
        },
      ],
    });
  });

  test("Duplikat erhält nächste Position und alle Abweichungen (FA-512); Löschen ist protokolliert (FA-513)", async () => {
    const copy = createdDeviceSchema.parse(
      (await h.call(planner, "post", `/field-devices/${ids.valve32}/duplicate`)).body,
    );
    const duplicated = await detail(copy.id);
    expect(duplicated.device.name).toBe("B015_228_2111_BAA_R03Vtl33");
    expect(
      duplicated.objects.find((object) => object.address === 1 && object.type === "AO"),
    ).toMatchObject({
      textFix: "Stellsignal Heizen",
      overrides: ["textFix", "gmsVisible"],
    });
    expect(duplicated.objects.some((object) => object.origin === "custom")).toBe(true);
    const removed = await h.call(
      planner,
      "delete",
      `/field-devices/${copy.id}?version=${duplicated.device.version}`,
    );
    expect(removed.status).toBe(204);
    // Gelöschte Object Names bleiben pro Objekt nachvollziehbar (FA-513, FA-704).
    const audit = await h.database.admin.query<{ old_values: { objectName?: string } }>(
      "select old_values from audit_log where entity = 'bacnet_object' and operation = 'delete'",
    );
    expect(audit.rows.map((row) => row.old_values.objectName)).toContain(
      "B015_228_2111_BAA_R03Vtl33_AO01",
    );
  });

  test("FA-514: Zwei von vier ändern, veraltete Auswahl vollständig ablehnen", async () => {
    const path = `/controllers/${ids.controllerB}/objects`;
    const read = async () =>
      objectPageSchema.parse((await h.call(owner, "get", path + "?limit=4")).body).rows;
    const before = await read();
    expect(before).toHaveLength(4);
    const selected = before
      .filter((entry) => entry.gmsVisible)
      .slice(0, 2)
      .reverse();
    expect(selected).toHaveLength(2);
    const body = {
      ids: selected.map((entry) => entry.id),
      versions: selected.map((entry) => entry.version),
      field: "gmsVisible",
      value: false,
    };
    const bulk = path + "/bulk";
    expect(
      (await h.call(owner, "post", bulk, { ids: body.ids, field: body.field, value: body.value }))
        .status,
    ).toBe(400);
    expect((await h.call(owner, "post", bulk, { ...body, versions: [1] })).status).toBe(400);
    expect((await h.call(contractor, "post", bulk, body)).status).toBe(403);
    expect((await h.call(owner, "post", bulk, body)).body).toEqual({ updated: 2 });
    const after = await read();
    expect(after.filter((entry) => !body.ids.includes(entry.id))).toEqual(
      before.filter((entry) => !body.ids.includes(entry.id)),
    );
    const changed = after.filter((entry) => body.ids.includes(entry.id));
    expect(changed.map((entry) => entry.gmsVisible)).toEqual([false, false]);
    const reset = {
      ...body,
      ids: changed.map((entry) => entry.id),
      value: true,
      versions: changed.map((entry) => entry.version),
    };
    const stale = await h.call(owner, "post", bulk, {
      ...reset,
      versions: reset.versions.map((v, index) => (index === 0 ? v : v - 1)),
    });
    expect(stale.status).toBe(409);
    expect(await read()).toEqual(after);
    expect((await h.call(owner, "post", bulk, reset)).body).toEqual({ updated: 2 });
  });

  test("FA-514: 2500 ausgewählte Objekte erreichen die Versionsprüfung", async () => {
    const result = await h.call(
      owner,
      "post",
      "/controllers/" + ids.controllerB + "/objects/bulk",
      {
        ids: Array.from({ length: 2500 }, () => randomUUID()),
        versions: Array.from({ length: 2500 }, () => 1),
        field: "gmsVisible",
        value: true,
      },
    );
    expect(result.body).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  test("PR-20: importierte HW-Anzahlen sind bis zur B5-Grenze speicherbar", () => {
    const values = saveDeviceBody.shape.objectValues;
    expect(values.safeParse({ MI01: { hwPoints: { DI: 32_767 } } }).success).toBe(true);
    expect(values.safeParse({ MI01: { hwPoints: { DI: 32_768 } } }).success).toBe(false);
  });

  test("FA-514 / PR-14: NC-Objekt behält bei Sammeländerung seine eigene Klasse", async () => {
    const id = await insertId(
      h.database.admin,
      "insert into bacnet_object (tenant_id,field_device_id,controller_id,type,address,object_name,description,text_fix,notification_class) values ($1,$2,$3,'NC',7,'B015_228_2111_BAA_R03Vtl32_NC007','Meldeklasse','Meldeklasse',7)",
      [h.tenant, ids.valve32, ids.controllerB],
    );
    try {
      const response = await h.call(
        owner,
        "post",
        "/controllers/" + ids.controllerB + "/objects/bulk",
        {
          ids: [id],
          versions: [1],
          field: "notificationClass",
          value: 98,
        },
      );
      expect(response.body).toMatchObject({ code: "RULES" });
    } finally {
      await h.database.admin.query("delete from bacnet_object where id=$1", [id]);
    }
  });

  test("Massenbearbeitung setzt GMS sichtbar für eine Auswahl (FA-514)", async () => {
    const page = objectPageSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/objects?type=AI`)).body,
    );
    const result = await h.call(owner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: page.rows.map((object) => object.id),
      versions: page.rows.map((row) => row.version),
      field: "gmsVisible",
      value: false,
    });
    expect(result.body).toEqual({ updated: 2 });
    const after = objectPageSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/objects?type=AI`)).body,
    );
    expect(after.rows.map((object) => [object.gmsVisible, object.overrides])).toEqual([
      [false, ["gmsVisible"]],
      [false, ["gmsVisible"]],
    ]);
  });
});

async function deviceNamed(suffix: string) {
  const list = deviceListSchema.parse(
    (await h.call(owner, "get", `/controllers/${ids.controllerB}/field-devices`)).body,
  );
  const found = list.devices.find((device) => device.name.endsWith(suffix));
  if (found === undefined) {
    throw new Error(`${suffix} fehlt`);
  }
  return detail(found.id);
}
describe("Gesendeter Gesamtstand (Review M7)", () => {
  test("FA-104, FA-708, T-07: Planungstext mit unveränderter JSONB-Spezifikation speichern", async () => {
    const response = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ position: 44 }),
    );
    const created = createdDeviceSchema.parse(response.body);
    const before = await detail(created.id);
    const url = `/field-devices/${before.device.id}`;
    try {
      const specification = {
        make: "Fabrikat",
        model: "Modell",
        kind: "Ventil",
        mountingLocation: "R01",
        phases: "1",
        currentType: "AC",
        power: "10 W",
      };
      const initial = await h.call(owner, "put", url, saveBody(before, { specification }));
      expect(initial.status).toBe(200);
      const loaded = await detail(before.device.id);
      expect(loaded.device.specification).toEqual(specification);
      const edited = await h.call(
        planner,
        "put",
        url,
        saveBody(loaded, {}, { AO01: { textFix: "Stellung Planer" } }),
      );
      expect(edited.status).toBe(200);
      const saved = await detail(before.device.id);
      expect(saved.objects[0]?.textFix).toBe("Stellung Planer");
      expect(saved.device.specification).toEqual(specification);
      for (const changed of [{ ...specification, make: "Anderes Fabrikat" }, {}]) {
        const forbidden = await h.call(
          planner,
          "put",
          url,
          saveBody(saved, { specification: changed }),
        );
        expect(forbidden.status).toBe(403);
      }
      expect(await detail(before.device.id)).toEqual(saved);
    } finally {
      const current = await detail(created.id);
      const removed = await h.call(owner, "delete", `${url}?version=${current.device.version}`);
      expect(removed.status).toBe(204);
    }
  });

  test("Platzhalter ausfüllen und neuer Text individuell wirken, ohne Abweichung (FA-505, FA-508)", async () => {
    const tem = await deviceNamed("ZulTem01");
    const saved = await h.call(
      owner,
      "put",
      `/field-devices/${tem.device.id}`,
      saveBody(tem, { placeholderValues: { AI01: { alarmDefinition: ["40°C"] } } }),
    );
    expect(saved.status).toBe(200);
    const filled = await detail(tem.device.id);
    // GMS sichtbar stammt aus der Massenbearbeitung oben; die Alarmdefinition ist keine Abweichung.
    expect(filled.objects[0]).toMatchObject({
      alarmDefinition: "Alarm = High_Limit = 40°C",
      overrides: ["gmsVisible"],
    });
    expect(filled.templateValues["AI01"]?.["alarmPattern"]).toBe("Alarm = High_Limit = ???");
    const valve = await deviceNamed("R01Vtl31");
    await h.call(
      planner,
      "put",
      `/field-devices/${valve.device.id}`,
      saveBody(valve, { textIndividual: "1-126" }),
    );
    const renamed = await detail(valve.device.id);
    expect(renamed.objects[0]).toMatchObject({
      description: "Raum Ventil 1-126 Stellsignal",
      overrides: [],
    });
  });

  test("Massenänderung prüft B3 und hebt die Geräteversion an (FA-514, PR-14)", async () => {
    const page = objectPageSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/objects?type=AO`)).body,
    );
    const objectIds = page.rows.map((object) => object.id);
    const wrong = await h.call(owner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: objectIds,
      versions: page.rows.map((row) => row.version),
      field: "notificationClass",
      value: 77,
    });
    expect(wrong.body).toMatchObject({ code: "RULES" });
    const stale = await detail(ids.valve32);
    await h.call(owner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: objectIds,
      versions: page.rows.map((row) => row.version),
      field: "notificationClass",
      value: 98,
    });
    const conflict = await h.call(
      planner,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(stale, {}),
    );
    expect(conflict.body).toMatchObject({ code: "VERSION_CONFLICT" });
    const reset = await h.call(owner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: objectIds,
      versions: page.rows.map((row) => row.version + 1),
      field: "notificationClass",
      value: null,
    });
    expect(reset.body).toEqual({ updated: objectIds.length });
    const after = await detail(ids.valve32);
    expect(after.objects.find((object) => object.type === "AO")).toMatchObject({
      notificationClass: null,
      overrides: ["textFix", "gmsVisible"],
    });
    const none = await h.call(owner, "post", `/controllers/${ids.controllerB}/objects/bulk`, {
      ids: ["00000000-0000-4000-8000-000000000000"],
      versions: [1],
      field: "gmsVisible",
      value: true,
    });
    expect(none.body).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  test("Duplikat ohne Instanznummern und BMK der Ausführung (FA-512)", async () => {
    await h.database.admin.query(
      "update bacnet_object set instance_number = 7, bmk = '1020Y2' where field_device_id = $1",
      [ids.valve32],
    );
    const copy = await h.call(planner, "post", `/field-devices/${ids.valve32}/duplicate`);
    expect(copy.status).toBe(201);
    const duplicated = await detail(createdDeviceSchema.parse(copy.body).id);
    expect(duplicated.objects.map((object) => [object.instanceNumber, object.bmk])).toEqual(
      duplicated.objects.map(() => [null, null]),
    );
    await h.call(
      planner,
      "delete",
      `/field-devices/${duplicated.device.id}?version=${duplicated.device.version}`,
    );
    await h.database.admin.query(
      "update bacnet_object set instance_number = null, bmk = null where field_device_id = $1",
      [ids.valve32],
    );
  });
});

describe("MS/TP unter der SPS (FA-209, FA-552)", () => {
  test("Vorschau und Anlage dürfen kein unbekanntes Busgerät als BAA behandeln", async () => {
    const path = `/controllers/${ids.controllerB}/field-devices`;
    const mstpDeviceId = randomUUID();
    for (const suffix of ["/preview", ""]) {
      expect((await h.call(planner, "post", path + suffix, body({ mstpDeviceId }))).status).toBe(
        404,
      );
    }
    expect(
      (
        await h.call(
          planner,
          "get",
          `/controllers/${ids.controllerB}/field-device-options?mstpDeviceId=${mstpDeviceId}`,
        )
      ).status,
    ).toBe(404);
  });

  test("BBA mit eigener Vorschau, Geräteliste, Zählern und gefilterter Objektseite, Gesamtprüfung bleibt vollständig", async () => {
    const path = `/controllers/${ids.controllerB}`;
    const mstp = mstpSchema.parse(
      (await h.call(owner, "post", path + "/mstp-devices", { name: "Raumregler" })).body,
    );
    expect(mstp.gaDevice).toBe("BBA");
    const rename = `/mstp-devices/${mstp.id}`;
    const change = { version: mstp.version, name: "Regler West" };
    expect((await h.call(owner, "patch", rename, change)).body).toMatchObject({
      gaDevice: "BBA",
      name: "Regler West",
    });
    expect((await h.call(owner, "patch", rename, change)).status).toBe(409);
    const devices = path + "/field-devices";
    const input = body({ mstpDeviceId: mstp.id, position: 14, textIndividual: "1-146" });
    const preview = previewSchema.parse(
      (await h.call(planner, "post", devices + "/preview", input)).body,
    );
    expect(preview.fieldDeviceName).toBe("B015_228_2111_BBA_R03Vtl14");
    const created = createdDeviceSchema.parse((await h.call(planner, "post", devices, input)).body);
    const list = async (query = "") =>
      deviceListSchema.parse((await h.call(planner, "get", devices + query)).body);
    const query = "?mstpDeviceId=" + mstp.id;
    const bus = await list(query);
    expect(bus.devices).toMatchObject([
      { id: created.id, mstpDeviceId: mstp.id, name: preview.fieldDeviceName },
    ]);
    expect(bus.counters.types.AO).toBe(1);
    expect(bus.counters.hw.AO).toBe(1);
    const cabinet = cabinetDetailSchema.parse(
      (await h.call(owner, "get", `/cabinets/${ids.cabinet}`)).body,
    );
    const b = cabinet.controllers.find((controller) => controller.id === ids.controllerB);
    expect(b?.mstpDevices).toMatchObject([
      { gaDevice: "BBA", counts: { fieldDevices: 1, objects: 1 } },
    ]);
    const plant = b?.plantCounts.find((plant) => plant.plantId === ids.plant2111);
    expect(plant?.direct.fieldDevices).toBe((plant?.fieldDevices ?? 0) - 1);
    expect(plant?.direct.objects).toBe((plant?.objects ?? 0) - 1);
    const direct = await list("?mstpDeviceId=direct");
    expect(direct.devices.every((device) => device.mstpDeviceId === null)).toBe(true);
    expect((await list()).devices.length).toBe(direct.devices.length + 1);
    const page = async (search: string) =>
      objectPageSchema.parse((await h.call(planner, "get", path + "/objects" + search)).body);
    expect(await page(query + "&type=AO&limit=1")).toMatchObject({
      total: 1,
      rows: [{ objectName: "B015_228_2111_BBA_R03Vtl14_AO01" }],
    });
    expect((await page(query + "&offset=1")).total).toBe(1);
    // FA-209, PR-17 · Die fehlenden HW-Angaben betreffen das MS/TP-Blatt.
    expect(await page(query + "&errors=true&type=AO")).toMatchObject({
      total: 1,
      rows: [{ objectName: "B015_228_2111_BBA_R03Vtl14_AO01" }],
    });
    expect(await page("?mstpDeviceId=direct&errors=true&type=AO&q=BBA")).toEqual({
      total: 0,
      rows: [],
    });
    expect((await page("?mstpDeviceId=direct&q=BBA")).total).toBe(0);
    expect((await page("?q=BBA")).total).toBe(1);
    expect((await h.call(owner, "get", path + "/objects?mstpDeviceId=invalid")).status).toBe(400);
  });
  test("FA-101, FA-209: die Abfragen zu Objektlisten und Zählern filtern zusätzlich zur RLS nach Mandant", async () => {
    const counts = new CountsRepository();
    const devices = new FieldDeviceRepository();
    const other = randomUUID();
    await inTenantTransaction(h.database.app.db, h.tenant, async (tx) => {
      const own = await counts.perAssignment(tx, [ids.controllerB], h.tenant);
      expect(own.byBus.size).toBe(1);
      expect((await counts.perAssignment(tx, [ids.controllerB], other)).byBus.size).toBe(0);
      expect((await counts.perCabinet(tx, [ids.cabinet], other)).size).toBe(0);
      expect((await counts.perPlant(tx, [ids.plant2111], other)).size).toBe(0);
      const foreign = { id: ids.controllerB, tenantId: other };
      expect(await devices.listByController(tx, foreign, null)).toEqual([]);
      expect(await devices.counterRows(tx, foreign, null)).toEqual([]);
      expect(await devices.objectsOfController(tx, foreign)).toEqual([]);
      expect(
        await devices.objectPage(
          tx,
          foreign,
          {
            type: undefined,
            plantId: undefined,
            deviation: undefined,
            responsibility: undefined,
            query: undefined,
            fieldDeviceIds: undefined,
          },
          { offset: 0, limit: 1 },
        ),
      ).toEqual({ total: 0, rows: [] });
    });
  });
});

const pick = (id: string, version = 1) => ({ id, version });

test("FA-210 #233 #242 – nur ausgewählte Geräte ändern, Sperre und Konflikt rollen die ganze Auswahl zurück", async () => {
  const room = roomSchema.parse(
    (
      await h.call(planner, "post", `/plants/${ids.plant2111}/rooms`, {
        kind: "R",
        roomNumber: "1-146",
        name: "Ruheraum",
      })
    ).body,
  );
  const path = `/rooms/${room.id}`;
  const create = async (position: number, textIndividual: string) => {
    const input = body({ systemPart: room.code, position, textIndividual });
    const device = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      input,
    );
    return createdDeviceSchema.parse(device.body).id;
  };
  const first = await create(87, "Decke 1-146");
  const second = await create(88, "Zuluft 1-146");
  // FA-210 #242 · Der Montageort in Spalte BB ist unabhängig von Spalte R.
  await h.database.admin.query("update field_device set specification=$1 where id=$2", [
    { mountingLocation: "G1 Küche 1-144" },
    first,
  ]);
  const original = await detail(first);
  const preview = await h.call(planner, "get", path + "/devices");
  expect(preview.status).toBe(200);
  expect(preview.body).toMatchObject([
    {
      id: first,
      roomNumber: "1-146",
      textIndividual: "Decke 1-146",
      mountingLocation: "G1 Küche 1-144",
      gaDevice: "BAA",
      canEdit: true,
    },
    { id: second, roomNumber: "1-146", textIndividual: "Zuluft 1-146", gaDevice: "BAA" },
  ]);
  const change = { version: room.version, roomNumber: "1-148", name: "Ruheraum" };
  const save = (devices: Array<ReturnType<typeof pick>>, agent = planner) =>
    h.call(agent, "patch", path, { ...change, devices });
  expect((await save([pick(first)], contractor)).status).toBe(403);
  expect((await save([pick(first), pick(first)])).status).toBe(400);
  expect((await save([pick(first), pick(second, 2)])).status).toBe(409);
  const foreign = await h.call(
    planner,
    "post",
    `/controllers/${ids.controllerB}/field-devices`,
    body({ systemPart: "R02", position: 89 }),
  );
  expect((await save([pick(createdDeviceSchema.parse(foreign.body).id)])).status).toBe(404);
  const admin = h.database.admin;
  await admin.query(
    `insert into field_device_lock(tenant_id,field_device_id,user_id,connection_id,expires_at)
    values($1,$2,$3,'room-test',now()+interval '2 minutes')`,
    [h.tenant, second, ids.owner],
  );
  await admin.query(
    "update tenant_member set display_name='Bauherr vor Ort' where tenant_id=$1 and user_id=$2",
    [h.tenant, ids.owner],
  );
  const locked = await h.call(planner, "get", path + "/devices");
  expect(locked.body).toMatchObject([
    { id: first, canEdit: true },
    { id: second, canEdit: false, lockedBy: "Bauherr vor Ort" },
  ]);
  const result = await save([pick(first), pick(second)]);
  expect(result.status).toBe(423);
  expect(result.body).toMatchObject({ message: expect.stringContaining("Bauherr vor Ort") });
  expect((await detail(first)).device.version).toBe(1);
  const response = await save([pick(first)]);
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ numberConfirmed: true, roomNumber: "1-148", version: 2 });
  const after = await detail(first);
  expect(after.device).toMatchObject({
    roomNumber: "1-148",
    version: 2,
    textIndividual: "Decke 1-146",
    specification: { mountingLocation: "G1 Küche 1-144" },
  });
  expect(after.objects).toEqual(original.objects);
  expect((await detail(second)).device).toMatchObject({ roomNumber: "1-146", version: 1 });
  const events = await admin.query(
    "select entity,operation from domain_event where scope->>'roomId'=$1",
    [room.id],
  );
  expect(events.rows).toEqual([{ entity: "field_device", operation: "bulk-update" }]);
  const audit = await admin.query(
    "select entity_id,old_values->>'roomNumber' as before,new_values->>'roomNumber' as after from audit_log where entity='field_device' and operation='update' and entity_id in ($1,$2)",
    [first, second],
  );
  expect(audit.rows).toEqual([{ entity_id: first, before: "1-146", after: "1-148" }]);
  expect((await save([pick(first, 2)])).status).toBe(409);
  await admin.query(
    "delete from field_device_lock where tenant_id=$1 and field_device_id=$2 and connection_id='room-test'",
    [h.tenant, second],
  );
});

test("FA-210 #241: Migration markiert nur nachgewiesene Altwerte des B5-Imports", async () => {
  const room = roomSchema.parse(
    (
      await h.call(planner, "post", `/plants/${ids.plant2111}/rooms`, {
        kind: "R",
        roomNumber: "Zuluft 1-146",
        name: "Zuluft 1-146",
      })
    ).body,
  );
  const devices: Array<string> = [];
  for (const position of [71, 72, 73]) {
    const created = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      body({ systemPart: room.code, position }),
    );
    devices.push(createdDeviceSchema.parse(created.body).id);
  }
  const migration = await readFile(
    new URL("../../drizzle/0026_field_device_room_confirmation.sql", import.meta.url),
    "utf8",
  );
  const client = await h.database.admin.connect();
  try {
    await client.query("begin");
    await client.query("update room set created_at=now() where id=$1", [room.id]);
    await client.query(
      "update field_device set created_at=now(),version=case when position=72 then 2 else 1 end where id=any($1::uuid[])",
      [devices],
    );
    await client.query(
      `insert into audit_log (tenant_id,entity,operation,entity_id,new_values)
      values ($1,'b5_import','bulk-update',null,jsonb_build_object('scope',jsonb_build_object('controlCabinetId',$2::text))),
        ($1,'room','create',$3,'{"name":"Zuluft 1-146","roomNumber":"Zuluft 1-146"}'),
        ($1,'field_device','create',$4,'{}'),($1,'field_device','create',$5,'{}')`,
      [h.tenant, ids.cabinet, room.id, devices[0], devices[1]],
    );
    const [, update] = migration.split("--> statement-breakpoint");
    if (!update) {
      throw new Error("Datenabgleich in 0026 fehlt");
    }
    expect((await client.query(update)).rowCount).toBe(1);
    expect((await client.query(update)).rowCount).toBe(0);
    const migrated = await client.query(
      "select old_values, new_values from audit_log where entity_id=$1 and operation='update'",
      [devices[0]],
    );
    expect(migrated.rows).toMatchObject([
      {
        old_values: { roomNumber: "Zuluft 1-146", roomNumberConfirmed: true },
        new_values: { roomNumber: "Zuluft 1-146", roomNumberConfirmed: false },
      },
    ]);
    const events = await client.query(
      "select visibility, visibility_id from domain_event where entity='field_device' and operation='bulk-update' and tx_id=pg_current_xact_id()",
    );
    expect(events.rows).toEqual([{ visibility: "cabinet", visibility_id: ids.cabinet }]);
    const rows = await client.query(
      "select position, version, room_number, room_number_confirmed from field_device where id=any($1::uuid[]) order by position",
      [devices],
    );
    expect(rows.rows).toEqual([
      { position: 71, version: 2, room_number: "Zuluft 1-146", room_number_confirmed: false },
      { position: 72, version: 2, room_number: "Zuluft 1-146", room_number_confirmed: true },
      { position: 73, version: 1, room_number: "Zuluft 1-146", room_number_confirmed: true },
    ]);
  } finally {
    await client.query("rollback");
    client.release();
  }
});

test("FA-210, PR-16 #241: Nur ausgewählte B5-Altwerte werden zu bestätigten Gerätenummern", async () => {
  const room = roomSchema.parse(
    (
      await h.call(planner, "post", `/plants/${ids.plant2111}/rooms`, {
        kind: "R",
        roomNumber: "1-146",
        name: "Ruheraum",
      })
    ).body,
  );
  const path = `/controllers/${ids.controllerB}/field-devices`;
  const create = async (position: number) =>
    createdDeviceSchema.parse(
      (
        await h.call(
          planner,
          "post",
          path,
          body({ systemPart: room.code, position, textIndividual: "Decke 1-146" }),
        )
      ).body,
    ).id;
  const first = await create(84);
  const other = await create(85);
  const admin = h.database.admin;
  const oldDraft = await detail(other);
  await admin.query(
    "update field_device set room_number_confirmed = false, version=version+1 where id in ($1, $2)",
    [first, other],
  );
  // FA-708: Ein vor 0026 offener Entwurf darf seinen Altwert nicht still bestätigen.
  const stale = await h.call(
    planner,
    "put",
    `/field-devices/${other}`,
    saveBody(oldDraft, { textIndividual: "Entwurf vor Migration" }),
  );
  expect(stale.status).toBe(409);
  const before = await detail(first);
  expect(before.device.roomNumber).toBeNull();
  expect(before.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        rule: "PR-16",
        target: expect.objectContaining({ field: "roomNumber" }),
      }),
    ]),
  );
  const devices: unknown = (await h.call(planner, "get", path)).body;
  expect(devices).toMatchObject({
    devices: expect.arrayContaining([expect.objectContaining({ id: first, roomNumber: null })]),
  });
  const url = `/rooms/${room.id}`;
  expect((await h.call(planner, "get", url + "/devices")).body).toMatchObject([
    { id: first, roomNumber: null, unverifiedRoomNumber: "1-146" },
    { id: other, roomNumber: null, unverifiedRoomNumber: "1-146" },
  ]);
  const save = await h.call(planner, "patch", url, {
    roomNumber: "1-146",
    name: room.name,
    version: room.version,
    devices: [pick(first, 2)],
  });
  expect(save.status).toBe(200);
  const confirmed = await detail(first);
  expect(confirmed.device).toMatchObject({
    version: 3,
    roomNumber: "1-146",
    textIndividual: "Decke 1-146",
  });
  expect(confirmed.findings.some((item) => item.rule === "PR-16")).toBe(false);
  expect(confirmed.objects).toEqual(before.objects);
  const pending = await detail(other);
  expect(pending.device).toMatchObject({ version: 2, roomNumber: null });
  const update = (current: Detail, changes: JsonBody) =>
    h.call(planner, "put", `/field-devices/${other}`, saveBody(current, changes));
  expect((await update(pending, { textIndividual: "Zuluft 1-146" })).status).toBe(200);
  const changed = await detail(other);
  expect(changed.device.roomNumber).toBeNull();
  expect(
    (
      await admin.query("select room_number,room_number_confirmed from field_device where id=$1", [
        other,
      ])
    ).rows,
  ).toEqual([{ room_number: "1-146", room_number_confirmed: false }]);
  expect((await update(changed, { roomNumber: "1-146" })).status).toBe(200);
  expect((await detail(other)).device.roomNumber).toBe("1-146");
  // FA-704: Bestätigung bei gleichbleibendem Text ist im Verlauf erkennbar.
  const audit = await admin.query(
    "select entity_id,old_values,new_values from audit_log where entity='field_device' and operation='update' and entity_id in ($1,$2) order by id",
    [first, other],
  );
  const unverified = { roomNumber: "1-146", roomNumberConfirmed: false };
  const accepted = { roomNumber: "1-146", roomNumberConfirmed: true };
  expect(audit.rows).toMatchObject([
    { entity_id: first, old_values: unverified, new_values: accepted },
    { entity_id: other, old_values: unverified, new_values: unverified },
    { entity_id: other, old_values: unverified, new_values: accepted },
  ]);
});

describe("Rechte nach Status (Pflichtenheft 2.3, T-07)", () => {
  test("in Prüfung ist alles gesperrt; in Phase 5 bearbeitet der Unternehmer nur U-Objekte", async () => {
    const original = await deviceNamed("ZulTem01");
    const alarmPath = "/field-devices/" + original.device.id;
    const changed = await h.call(
      owner,
      "put",
      alarmPath,
      saveBody(original, {}, { AI01: { alarmDefinition: "Alarm = High_Limit = 45°C" } }),
    );
    expect(changed.status).toBe(200);
    await h.database.admin.query(
      "update sps_controller set status = 'review-phase-3' where id = $1",
      [ids.controllerB],
    );
    const locked = await detail(ids.valve32);
    expect(
      (
        await h.call(
          planner,
          "put",
          `/field-devices/${ids.valve32}`,
          saveBody(locked, { bmk: "X" }),
        )
      ).status,
    ).toBe(403);
    await h.database.admin.query(
      "update sps_controller set status = 'execution-phase-5' where id = $1",
      [ids.controllerB],
    );
    await h.database.admin.query("update project set phase = 'phase-5' where id = $1", [
      ids.project,
    ]);

    // FA-506/508: Ein fremder P-Alarm bleibt auch beim Ausfüllen eines Platzhalters geschützt.
    const protectedAlarm = await detail(original.device.id);
    const inherited = { AI01: { gmsVisible: protectedAlarm.objects[0]?.gmsVisible ?? true } };
    for (const limit of ["45°C", "50°C"]) {
      const denied = await h.call(
        contractor,
        "put",
        alarmPath,
        saveBody(protectedAlarm, {
          placeholderValues: { AI01: { alarmDefinition: [limit] } },
          objectValues: inherited,
        }),
      );
      expect(denied.status).toBe(403);
    }
    const current = await detail(ids.valve32);
    const pObject = await h.call(
      contractor,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(current, {}, { AO01: { textFix: "Anders" } }),
    );
    expect(pObject.status).toBe(403);
    const ownText = await h.call(
      contractor,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(current, {}, { AO01: { textIndividual: "Heizgruppe" } }),
    );
    expect(ownText.status).toBe(403);
    const uObject = await h.call(
      contractor,
      "put",
      `/field-devices/${ids.valve32}`,
      saveBody(current, {}, { AI01: { unit: "mA" } }),
    );
    expect(uObject.status).toBe(200);
    expect((await h.call(planner, "post", `/field-devices/${ids.valve32}/duplicate`)).status).toBe(
      403,
    );
    await h.database.admin.query("update sps_controller set status = 'draft' where id = $1", [
      ids.controllerB,
    ]);
    await h.database.admin.query("update project set phase = 'phase-3' where id = $1", [
      ids.project,
    ]);
    const reset = await h.call(
      owner,
      "put",
      alarmPath,
      saveBody(protectedAlarm, { objectValues: inherited }),
    );
    expect(reset.status).toBe(200);
  });
});

describe("Vorlagen-Update übernehmen (FA-405, PR-19)", () => {
  test("neue Version wird angeboten; Übernahme behält Überschreibungen", async () => {
    await publish("Master V2.2.4", true);
    const current = await detail(ids.valve32);
    expect(current.update).toMatchObject({
      latestVersion: 2,
      changes: [{ kind: "added", address: "BI01" }],
    });
    const updated = await h.call(owner, "post", `/field-devices/${ids.valve32}/template-update`, {
      version: current.device.version,
    });
    expect(updated.status).toBe(200);
    const after = await detail(ids.valve32);
    expect(after.device.templateVersion).toBe(2);
    expect(after.update).toBeNull();
    expect(after.objects.map((object) => object.objectName)).toContain(
      "B015_228_2111_BAA_R03Vtl32_BI01",
    );
    expect(after.objects.find((object) => object.type === "AO")).toMatchObject({
      textFix: "Stellsignal Heizen",
      overrides: ["textFix", "gmsVisible"],
    });
    expect(after.objects.find((object) => object.type === "AI")?.unit).toBe("mA");
  });
});

describe("Leistung (NFA-102)", () => {
  test("Controller mit 20'000 Objekten: Seite, Filter und Zähler unter 1 s", async () => {
    const admin = h.database.admin;
    const controllerC = await insertId(
      admin,
      "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'C', 1501229)",
      [h.tenant, ids.cabinet],
    );
    await admin.query(
      "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
      [h.tenant, controllerC, ids.plant2111, ids.cabinet],
    );
    // FA-551: dieselbe Anlage ist B und C zugewiesen, bei C zunächst noch leer.
    const cabinet = async () =>
      cabinetDetailSchema.parse((await h.call(owner, "get", "/cabinets/" + ids.cabinet)).body);
    expect(await cabinet()).toMatchObject({
      controllers: expect.arrayContaining([
        expect.objectContaining({
          id: controllerC,
          plantCounts: [
            {
              plantId: ids.plant2111,
              fieldDevices: 0,
              objects: 0,
              direct: { fieldDevices: 0, objects: 0 },
            },
          ],
        }),
      ]),
    });
    // 2000 Feldgeräte mit je 10 Objekten. R03Vtl01 und R03Vtl02 haben eine gültige B4-Kombination.
    await admin.query(
      `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position, catalog_version_id, template_pattern, template_version, room_number)
       select $1, $2, $3, case when n<2 then 'R03' else 'A' || lpad((n / 99)::text, 2, '0') end, 'Vtl', n % 99 + 1, $4, 'AaaVtlNN', 1, case when n<2 then '1-146' end
       from generate_series(0, 1999) n`,
      [h.tenant, controllerC, ids.plant2111, ids.catalog],
    );
    await admin.query(
      `insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description, text_fix)
       select fd.tenant_id, fd.id, fd.controller_id, 'AI', a,
              'B015_228_2111_CAA_' || fd.system_part || 'Vtl' || lpad(fd.position::text, 2, '0') || '_AI' || lpad(a::text, 2, '0'),
              'Anlageteil Ventil Messwert ' || a, 'Messwert ' || a
       from field_device fd, generate_series(1, 10) a where fd.controller_id = $1`,
      [controllerC],
    );
    // PR-14 auf genau einem Objekt. Die Gerätekombination A17 ist zusätzlich ein PR-06-Fehler.
    await admin.query(
      "update bacnet_object set state_text = 'Nicht in B2' where controller_id=$1 and object_name like '%R03Vtl01_AI01'",
      [controllerC],
    );
    // PR-13: Das Referenzziel liegt ausserhalb der Suche, aber im selben Gerät.
    await admin.query(
      "update bacnet_object set ref_object = 'AI02' where controller_id=$1 and object_name like '%R03Vtl01_AI03'",
      [controllerC],
    );
    // PR-17 · Nur das ausgefilterte AI02 hat Hardwarepunkte. AI03 hat selbst keine.
    await admin.query(
      "update bacnet_object set hw_ai = 3, remark = '??? und ???', alarm_definition = '???' where controller_id=$1 and object_name like '%R03Vtl02_AI02'",
      [controllerC],
    );
    await admin.query("analyze field_device; analyze bacnet_object");
    const timed = async (path: string) => {
      const started = performance.now();
      const response = await h.call(owner, "get", path);
      expect(response.status).toBe(200);
      return { body: response.body, ms: performance.now() - started };
    };
    const firstPage = await timed(`/controllers/${controllerC}/objects?limit=500`);
    const search = await timed(`/controllers/${controllerC}/objects?q=A17Vtl&type=AI&limit=500`);
    const lastPage = await timed(`/controllers/${controllerC}/objects?offset=19500&limit=500`);
    const errors = await timed(
      `/controllers/${controllerC}/objects?errors=true&type=AI&q=A17Vtl&plantId=${ids.plant2111}&limit=50`,
    );
    const single = await timed(`/controllers/${controllerC}/objects?errors=true&q=R03Vtl01`);
    expect(objectPageSchema.parse(single.body).rows.map((row) => row.objectName)).toEqual([
      "B015_228_2111_CAA_R03Vtl01_AI01",
    ]);
    expect(objectPageSchema.parse(errors.body).total).toBe(990);
    expect(objectPageSchema.parse(errors.body).rows).toHaveLength(50);
    const list = await timed(`/controllers/${controllerC}/field-devices`);
    expect(objectPageSchema.parse(firstPage.body).total).toBe(20_000);
    expect(objectPageSchema.parse(search.body).total).toBe(990);
    expect(objectPageSchema.parse(lastPage.body).rows).toHaveLength(500);
    const deviceList = deviceListSchema.parse(list.body);
    expect(deviceList.devices).toHaveLength(2000);
    expect(deviceList.devices.find((device) => device.name.endsWith("_R03Vtl02"))).toMatchObject({
      objectCount: 10,
      hwObjectCount: 1,
      openPlaceholders: 3,
    });
    expect(deviceList.counters.types.AI).toBe(20_000);
    expect(deviceList.counters.hw.AI).toBe(3);
    const reference = await timed(
      `/controllers/${controllerC}/objects?errors=true&q=R03Vtl01_AI03`,
    );
    expect(objectPageSchema.parse(reference.body)).toEqual({ total: 0, rows: [] });
    const sibling = await timed(`/controllers/${controllerC}/objects?errors=true&q=R03Vtl02_AI03`);
    expect(objectPageSchema.parse(sibling.body)).toMatchObject({
      total: 1,
      rows: [{ objectName: "B015_228_2111_CAA_R03Vtl02_AI03" }],
    });
    // FA-552 · Nur die gesuchte Zeile eines insgesamt fehlerhaften Geräts darf erscheinen.
    const partial = await timed(`/controllers/${controllerC}/objects?errors=true&q=A17Vtl01_AI03`);
    expect(objectPageSchema.parse(partial.body)).toMatchObject({
      total: 1,
      rows: [{ objectName: "B015_228_2111_CAA_A17Vtl01_AI03" }],
    });
    const beyond = await timed(
      `/controllers/${controllerC}/objects?errors=true&q=A17Vtl&limit=10&offset=990`,
    );
    expect(objectPageSchema.parse(beyond.body)).toEqual({ total: 990, rows: [] });
    const empty = await timed(`/controllers/${controllerC}/objects?errors=true&q=OhneTreffer`);
    expect(objectPageSchema.parse(empty.body)).toEqual({ total: 0, rows: [] });

    expect(await cabinet()).toMatchObject({
      controllers: expect.arrayContaining([
        expect.objectContaining({
          id: controllerC,
          plantCounts: [
            {
              plantId: ids.plant2111,
              fieldDevices: 2000,
              objects: 20_000,
              direct: { fieldDevices: 2000, objects: 20_000 },
            },
          ],
        }),
      ]),
    });
    checkObjectTimes("Feldgeräte", {
      firstPage,
      search,
      lastPage,
      list,
      errors,
      single,
      reference,
    });
  });
});
