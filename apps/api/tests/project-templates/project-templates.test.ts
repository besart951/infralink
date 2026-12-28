import pg from "pg";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import {
  catalogImportReportSchema,
  catalogVersionSchema,
} from "../../src/catalog/catalog.schemas.ts";
import {
  createdDeviceSchema,
  deviceDetailSchema,
  deviceOptionsSchema,
} from "../../src/devices/field-device.schemas.ts";
import {
  projectTemplateListSchema,
  projectTemplateSchema,
} from "../../src/project-templates/project-template.schemas.ts";
import { reviewStateSchema } from "../../src/review/review.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness, JsonBody } from "../support/harness.ts";
import { masterWorkbook, row, startHarness } from "../support/harness.ts";
import { referenceCatalog } from "../support/reference-master.ts";

/**
 * Projektvorlagen am Referenzprojekt 228 1111 00 (FA-409 bis FA-413, PR-18, T-16, ADR 0006): Variante von AaaVtlNN
 * ohne AI01, Geräte daraus, Update nach Änderung, Bestätigung, neuer Apparat mit B4-Antrag, neuere Basis.
 */

let h: Harness;
let owner: TestAgent;
let planner: TestAgent;
let contractor: TestAgent;
let outsider: TestAgent;
const ids = {
  controllerB: "",
  plant2111: "",
  project: "",
  other: "",
  otherController: "",
  otherPlant: "",
};

// T-16 prüft das Entfernen eines regulären Objekts, zusätzlich zum optionalen AI01 des Ventils.
function variantMaster(extended: boolean) {
  const base = referenceCatalog(extended);
  const ver = { H: "P", J: "Anlageteil", K: "Testgerät", N: "Aaa", O: "Ver", P: "NN" };
  return masterWorkbook({
    ...base,
    definition: [
      ...base.definition,
      row(ver),
      row({ ...ver, S: "Sollwert", AL: "AV01", AT: "%" }),
      row({ ...ver, S: "Istwert", AL: "AI01", AS: "1", AT: "%" }),
    ],
    apparatus: [...base.apparatus, ["Ver", "Testgerät"]],
    hierarchy: [...base.hierarchy, row({ B: "2111", C: "RNN", F: "Ver" })],
  });
}

async function choices(part: string, apparatus: string) {
  return deviceOptionsSchema.parse(
    (
      await h.call(
        planner,
        "get",
        `/controllers/${ids.controllerB}/field-device-options?plantId=${ids.plant2111}&systemPart=${part}&apparatus=${apparatus}`,
      )
    ).body,
  );
}

async function publish(label: string, workbook: Buffer) {
  const report = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", workbook, label)).body,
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
  await publish("Master V2.2.3", await variantMaster(false));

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
  ids.project = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate', '2026-01-01', '2026-12-31')",
    [tenant],
  );
  ids.other = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Anderes', '2026-01-01', '2026-12-31')",
    [tenant],
  );

  async function connectCabinet(
    project: string,
    firstPlant: number,
    plant: number,
    instance: number,
  ) {
    const cabinet = await insertId(
      admin,
      "insert into control_cabinet (tenant_id, building_group_id, first_plant, name, iws_code_id) values ($1, $2, $4, 'Klimazentrale', $3)",
      [tenant, group, iws, firstPlant],
    );
    const plantId = await insertId(
      admin,
      "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, $4, 'Raumautomation')",
      [tenant, group, cabinet, plant],
    );
    const controller = await insertId(
      admin,
      "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'B', $3)",
      [tenant, cabinet, instance],
    );
    await admin.query(
      "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
      [tenant, controller, plantId, cabinet],
    );
    await admin.query(
      "insert into project_control_cabinet (tenant_id, project_id, control_cabinet_id) values ($1, $2, $3)",
      [tenant, project, cabinet],
    );

    return { controller, plantId };
  }
  const main = await connectCabinet(ids.project, 1111, 2111, 1_501_228);
  ids.controllerB = main.controller;
  ids.plant2111 = main.plantId;
  const other = await connectCabinet(ids.other, 1112, 2112, 1_501_229);
  ids.otherController = other.controller;
  ids.otherPlant = other.plantId;
  await admin.query(
    "insert into room (tenant_id, plant_id, kind, index, room_number, name) values ($1, $2, 'R', 3, '1-147', 'Raum')",
    [tenant, ids.otherPlant],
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

type Template = z.infer<typeof projectTemplateSchema>;

async function createTemplate(agent: TestAgent, payload: JsonBody): Promise<Template> {
  const response = await h.call(agent, "post", `/projects/${ids.project}/templates`, payload);
  expect(response.status).toBe(201);
  return projectTemplateSchema.parse(response.body);
}

async function listTemplates() {
  return projectTemplateListSchema.parse(
    (await h.call(owner, "get", `/projects/${ids.project}/templates`).expect(200)).body,
  ).templates;
}

/** #300 · Echte PostgreSQL-Zugriffe einer API-Anfrage zählen. Antworten und SQL bleiben unverändert. */
async function withCatalogReads<T>(run: () => Promise<T>) {
  const queries = vi.spyOn(pg.Client.prototype, "query");
  try {
    const result = await run();
    const reads = queries.mock.calls.filter(([query]) => {
      const command: unknown = query;
      const text =
        typeof command === "object" && command !== null && "text" in command
          ? command.text
          : command;
      return (
        typeof text === "string" &&
        /\b(from|join)\s+"?(catalog_version|object_data_template)\b/i.test(text)
      );
    }).length;
    expect(reads).toBeGreaterThan(0);
    return { result, reads };
  } finally {
    queries.mockRestore();
  }
}

let variant: Template;
let device = "";

describe("Projektvorlagen (FA-409 bis FA-413, ADR 0006)", () => {
  test("Variante ableiten und anpassen; nur im eigenen Projekt (FA-409, FA-410, FA-412)", async () => {
    const derived = await createTemplate(planner, { kind: "variant", basePattern: "AaaVtlNN" });
    expect(derived).toMatchObject({
      pattern: "AaaVtlNN",
      variant: 2,
      label: "AaaVtlNN · Variante 2",
      status: "open",
      revision: 1,
      changes: [],
    });
    const second = await createTemplate(planner, { kind: "variant", basePattern: "AaaVtlNN" });
    expect(second.variant).toBe(3);
    expect(
      (await h.call(planner, "delete", `/project-templates/${second.id}?version=${second.version}`))
        .status,
    ).toBe(204);
    const updated = await h.call(planner, "put", `/project-templates/${derived.id}`, {
      version: derived.version,
      title: "Ventil ohne Rückmeldung",
      objects: derived.objects.filter((object) => object.type !== "AI"),
    });
    expect(updated.status).toBe(200);
    variant = projectTemplateSchema.parse(updated.body);
    expect(variant).toMatchObject({ revision: 2, changes: [{ kind: "removed", address: "AI01" }] });
    // Der Katalog bleibt, ein anderes Projekt sieht nichts (FA-412).
    const catalog = await h.database.admin.query<{ objects: Array<unknown> }>(
      "select objects from object_data_template where pattern = 'AaaVtlNN'",
    );
    expect(catalog.rows[0]?.objects).toHaveLength(2);
    const other = projectTemplateListSchema.parse(
      (await h.call(owner, "get", `/projects/${ids.other}/templates`)).body,
    );
    expect(other.templates).toHaveLength(0);
  });

  test("Gerät aus der Variante: ohne AI01, Änderung macht es veraltet (T-16, FA-405)", async () => {
    const created = await h.call(planner, "post", `/controllers/${ids.controllerB}/field-devices`, {
      plantId: ids.plant2111,
      systemPart: "R03",
      apparatus: "Vtl",
      templatePattern: "AaaVtlNN",
      projectTemplateId: variant.id,
      position: 14,
      enabledOptionals: ["AI01"],
    });
    expect(created.status).toBe(201);
    device = createdDeviceSchema.parse(created.body).id;
    const objects = await h.database.admin.query<{ object_name: string }>(
      "select object_name from bacnet_object where field_device_id = $1 order by object_name",
      [device],
    );
    expect(objects.rows.map((row) => row.object_name)).toEqual(["B015_228_2111_BAA_R03Vtl14_AO01"]);
    const changed = await h.call(planner, "put", `/project-templates/${variant.id}`, {
      version: variant.version,
      title: variant.title,
      objects: variant.objects.map((object) => ({ ...object, textFix: "Stellsignal Ventil" })),
    });
    variant = projectTemplateSchema.parse(changed.body);
    const detail = z
      .object({ update: z.object({ latestVersion: z.int() }).nullable() })
      .parse((await h.call(planner, "get", `/field-devices/${device}`)).body);
    expect(detail.update?.latestVersion).toBe(3);
    // Die Liste «veraltet» kennt die Revision der Projektvorlage (FA-405, FA-412).
    const outdated = z
      .array(z.object({ fieldDeviceId: z.uuid(), latestVersion: z.int() }))
      .parse((await h.call(owner, "get", `/catalog/outdated?projectId=${ids.project}`)).body);
    expect(outdated).toEqual([
      expect.objectContaining({ fieldDeviceId: device, latestVersion: 3 }),
    ]);
    const version = z
      .object({ device: z.object({ version: z.int() }) })
      .parse((await h.call(planner, "get", `/field-devices/${device}`)).body).device.version;
    const applied = await h.call(planner, "post", `/field-devices/${device}/template-update`, {
      version,
    });
    expect(applied.status).toBe(200);
    const after = await h.database.admin.query<{ text_fix: string; template_version: number }>(
      "select o.text_fix, d.template_version from bacnet_object o join field_device d on d.id = o.field_device_id where d.id = $1",
      [device],
    );
    expect(after.rows).toEqual([{ text_fix: "Stellsignal Ventil", template_version: 3 }]);
    // Eine Variante eines anderen Projekts ist nicht wählbar.
    const foreign = await h.call(owner, "post", `/projects/${ids.other}/templates`, {
      kind: "variant",
      basePattern: "AaaVtlNN",
    });
    const foreignId = projectTemplateSchema.parse(foreign.body).id;
    const rejected = await h.call(
      planner,
      "post",
      `/controllers/${ids.controllerB}/field-devices`,
      {
        plantId: ids.plant2111,
        systemPart: "R03",
        apparatus: "Vtl",
        templatePattern: "AaaVtlNN",
        projectTemplateId: foreignId,
        position: 15,
      },
    );
    expect(rejected.body).toMatchObject({ code: "TEMPLATE_MISMATCH" });
  });

  test("Prüfansicht zeigt die Variante einmal; nur MTE bestätigt, Änderung öffnet wieder (PR-18)", async () => {
    const state = reviewStateSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/review`)).body,
    );
    expect(state.projectTemplates).toHaveLength(1);
    expect(state.projectTemplates[0]).toMatchObject({
      label: "AaaVtlNN · Variante 2",
      status: "open",
      deviceCount: 1,
      changes: [
        { kind: "changed", address: "AO01", fields: ["textFix"] },
        { kind: "removed", address: "AI01" },
      ],
    });
    expect(state.canConfirmTemplates).toBe(true);
    const body = { version: variant.version };
    expect(
      (await h.call(planner, "post", `/project-templates/${variant.id}/confirm`, body)).status,
    ).toBe(403);
    const confirmed = projectTemplateSchema.parse(
      (await h.call(owner, "post", `/project-templates/${variant.id}/confirm`, body)).body,
    );
    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.confirmedRevision).toBe(3);
    // Ein neuer Titel ändert weder Revision noch Bestätigung.
    const renamed = projectTemplateSchema.parse(
      (
        await h.call(planner, "put", `/project-templates/${variant.id}`, {
          version: confirmed.version,
          title: "Ventil Variante",
          objects: confirmed.objects,
        })
      ).body,
    );
    expect(renamed).toMatchObject({ revision: 3, status: "confirmed" });
    const stale = await h.call(planner, "put", `/project-templates/${variant.id}`, {
      version: confirmed.version,
      title: "veraltet",
      objects: confirmed.objects,
    });
    expect(stale.body).toMatchObject({ code: "VERSION_CONFLICT" });
    const reopened = projectTemplateSchema.parse(
      (
        await h.call(planner, "put", `/project-templates/${variant.id}`, {
          version: renamed.version,
          title: renamed.title,
          objects: renamed.objects.map((object) => ({ ...object, unit: "K" })),
        })
      ).body,
    );
    expect(reopened).toMatchObject({ status: "open", revision: 4, confirmedRevision: null });
    variant = reopened;
    const again = reviewStateSchema.parse(
      (await h.call(owner, "get", `/controllers/${ids.controllerB}/review`)).body,
    );
    expect(again.projectTemplates[0]).toMatchObject({ olderDeviceCount: 1, revision: 4 });
    const used = await h.call(
      owner,
      "delete",
      `/project-templates/${variant.id}?version=${variant.version}`,
    );
    expect(used.body).toMatchObject({ code: "IN_USE" });
  });

  test("T-16, FA-409 bis FA-412, PR-18: AaaVerNN ohne AV01 einmal für zwei Geräte bestätigen", async () => {
    const listOtherProjectTemplates = async () =>
      projectTemplateListSchema.parse(
        (await h.call(owner, "get", `/projects/${ids.other}/templates`)).body,
      ).templates;
    const control = await h.call(
      owner,
      "post",
      `/controllers/${ids.otherController}/field-devices`,
      {
        plantId: ids.otherPlant,
        systemPart: "R03",
        apparatus: "Ver",
        templatePattern: "AaaVerNN",
        position: 21,
      },
    );
    expect(control.status).toBe(201);
    const controlId = createdDeviceSchema.parse(control.body).id;
    const readControl = async () =>
      deviceDetailSchema.parse((await h.call(owner, "get", `/field-devices/${controlId}`)).body);
    const original = await readControl();
    expect(original.objects.map((object) => object.objectName)).toContain(
      "B015_228_2112_BAA_R03Ver21_AV01",
    );
    const catalogObjects = async () =>
      (
        await h.database.admin.query<{ objects: Array<unknown> }>(
          "select objects from object_data_template where pattern = 'AaaVerNN'",
        )
      ).rows;
    const catalogBefore = await catalogObjects();
    expect(catalogBefore).toHaveLength(1);
    const before = await listOtherProjectTemplates();
    const derived = await createTemplate(planner, { kind: "variant", basePattern: "AaaVerNN" });
    expect(derived.label).toBe("AaaVerNN · Variante 2");
    // T-05, PR-06 · Eine vorhandene Projektvariante darf Ver an Zul nicht freischalten.
    const otherPart = await choices("Zul", "Ver");
    expect(otherPart.apparatus.map((t) => t.code)).toEqual(["Tem"]);
    expect(otherPart.templates).toEqual([]);
    expect(otherPart.projectTemplates).toEqual([]);
    expect(otherPart.position).toBeNull();
    // Ein normaler offener B4-Antrag ist noch keine Freigabe für die Katalogvariante.
    const pending = await h.call(planner, "post", "/b4-requests", {
      plantCode: 2111,
      systemPart: "Zul",
      apparatus: "Ver",
      reason: "Prüfung der Auswahl",
    });
    expect(pending.status).toBe(201);
    expect((await choices("Zul", "Ver")).apparatus.map((t) => t.code)).not.toContain("Ver");
    const room = await choices("R03", "Ver");
    expect(room.apparatus.map((t) => t.code)).toContain("Ver");
    expect(room.projectTemplates.map((t) => t.id)).toContain(derived.id);
    expect(derived.objects).toContainEqual(
      expect.objectContaining({ type: "AV", address: 1, optional: false }),
    );
    const edited = projectTemplateSchema.parse(
      (
        await h.call(planner, "put", `/project-templates/${derived.id}`, {
          version: derived.version,
          title: "Testgerät ohne Sollwert",
          objects: derived.objects.filter((object) => object.type !== "AV" || object.address !== 1),
        })
      ).body,
    );
    const removed = [{ kind: "removed", address: "AV01", fields: [] }];
    expect(edited.changes).toEqual(removed);
    for (const position of [21, 22]) {
      const created = await h.call(
        planner,
        "post",
        `/controllers/${ids.controllerB}/field-devices`,
        {
          plantId: ids.plant2111,
          systemPart: "R03",
          apparatus: "Ver",
          templatePattern: "AaaVerNN",
          projectTemplateId: edited.id,
          position,
        },
      );
      expect(created.status).toBe(201);
      const id = createdDeviceSchema.parse(created.body).id;
      const detail = deviceDetailSchema.parse(
        (await h.call(planner, "get", `/field-devices/${id}`)).body,
      );
      expect(detail.objects.map((object) => object.objectName)).toEqual([
        `B015_228_2111_BAA_R03Ver${position}_AI01`,
      ]);
    }
    const reviewVariant = async () => {
      const state = reviewStateSchema.parse(
        (await h.call(owner, "get", `/controllers/${ids.controllerB}/review`)).body,
      );
      return state.projectTemplates.filter((template) => template.id === edited.id);
    };
    expect(await reviewVariant()).toMatchObject([
      { label: derived.label, deviceCount: 2, status: "open", changes: removed },
    ]);
    const confirmed = await h.call(owner, "post", `/project-templates/${edited.id}/confirm`, {
      version: edited.version,
    });
    expect(projectTemplateSchema.parse(confirmed.body).confirmedRevision).toBe(edited.revision);
    expect(await reviewVariant()).toMatchObject([{ status: "confirmed", deviceCount: 2 }]);
    expect(await listOtherProjectTemplates()).toEqual(before);
    expect(await readControl()).toEqual(original);
    expect(await catalogObjects()).toEqual(catalogBefore);
  });

  test("Rechte nach Phase: Unternehmer nicht in Phase 3, Lesezugriff nie (FA-412)", async () => {
    const denied = await h.call(contractor, "post", `/projects/${ids.project}/templates`, {
      kind: "variant",
      basePattern: "AaaTemNN",
    });
    expect(denied.status).toBe(403);
    const list = projectTemplateListSchema.parse(
      (await h.call(contractor, "get", `/projects/${ids.project}/templates`)).body,
    );
    expect(list.canEdit).toBe(false);
    expect((await h.call(outsider, "get", `/projects/${ids.project}/templates`)).status).toBe(404);
    await h.database.admin.query("update project set status = 'closed' where id = $1", [ids.other]);
    const closed = await h.call(owner, "post", `/projects/${ids.other}/templates`, {
      kind: "variant",
      basePattern: "AaaTemNN",
    });
    expect(closed.status).toBe(403);
    const inCatalog = await h.call(owner, "post", `/projects/${ids.project}/templates`, {
      kind: "new",
      pattern: "AaaVtlNN",
      title: "Ventil",
      plantCode: 2111,
      reason: "doppelt",
      objects: variant.objects,
    });
    expect(inCatalog.body).toMatchObject({ code: "IN_CATALOG" });
  });

  test("FA-411 PR-06 #242 · Ungültiger Raum im Muster oder im Antrag erzeugt keine Projektvorlage", async () => {
    for (const [pattern, b4SystemPart] of [
      ["AaaTmpNN", "Z00"],
      ["R00TmpNN", "R01"],
    ] as const) {
      const result = await h.call(planner, "post", `/projects/${ids.project}/templates`, {
        kind: "new",
        pattern,
        b4SystemPart,
        title: "Test",
        plantCode: 2111,
        reason: "Prüfung",
        objects: [
          {
            type: "BI",
            address: 1,
            textFix: "Betrieb",
            hwPoints: { DI: 1 },
            gmsVisible: true,
            optional: false,
            responsibility: "P",
          },
        ],
      });
      expect(result.body).toMatchObject({ code: "PR-06" });
      expect(result.status).toBe(422);
    }
    expect(
      (
        await h.database.admin.query(
          "select id from b4_request where tenant_id=$1 and apparatus='Tmp'",
          [h.tenant],
        )
      ).rows,
    ).toEqual([]);
  });

  test("neuer Apparat ohne Katalogvorlage mit B4-Antrag (FA-411)", async () => {
    const ulh = await createTemplate(planner, {
      kind: "new",
      pattern: "AaaUlhNN",
      title: "Umluftheizung",
      category: "Heizung",
      plantCode: 2111,
      b4SystemPart: "R01",
      reason: "Apparat aus ETH-BACnet-Code, fehlt in B4",
      objects: [
        {
          type: "BI",
          address: 1,
          textFix: "Betrieb",
          hwPoints: { DI: 1 },
          gmsVisible: true,
          optional: false,
          responsibility: "P",
        },
      ],
    });
    expect(ulh).toMatchObject({
      baseVersion: null,
      latestBase: null,
      changes: [{ kind: "added", address: "BI01" }],
    });
    expect(await listTemplates()).toContainEqual(ulh);
    const request = await h.database.admin.query<{ status: string; apparatus: string }>(
      "select status, apparatus from b4_request where id = $1",
      [ulh.b4RequestId],
    );
    expect(request.rows).toEqual([{ status: "open", apparatus: "Ulh" }]);
    // FA-407 · Ein verknüpfter Altantrag darf ungültige Kürzel nicht wieder wählbar machen.
    try {
      for (const invalid of ["R00", "Z00"]) {
        await h.database.admin.query("update b4_request set system_part=$1 where id=$2", [
          invalid,
          ulh.b4RequestId,
        ]);
        const old = await choices(invalid, "Ulh");
        expect(old.systemParts.map((part) => part.code)).not.toContain(invalid);
        expect(old.apparatus).toEqual([]);
      }
    } finally {
      await h.database.admin.query("update b4_request set system_part='R01' where id=$1", [
        ulh.b4RequestId,
      ]);
    }
    // FA-411 · Ausschliesslich der beantragte Bereich und das kanonische Raumkürzel gelten.
    expect((await choices("R03", "Ulh")).projectTemplates.map((t) => t.id)).toEqual([ulh.id]);
    expect((await choices("Zul", "Ulh")).apparatus.map((t) => t.code)).not.toContain("Ulh");
    const created = await h.call(planner, "post", `/controllers/${ids.controllerB}/field-devices`, {
      plantId: ids.plant2111,
      systemPart: "R03",
      apparatus: "Ulh",
      templatePattern: "AaaUlhNN",
      projectTemplateId: ulh.id,
      position: 1,
    });
    expect(created.status).toBe(201);
    const replacements = z
      .array(z.object({ fieldDeviceId: z.uuid() }))
      .parse((await h.call(owner, "get", `/catalog/replacements?projectId=${ids.project}`)).body);
    expect(replacements.map((entry) => entry.fieldDeviceId)).not.toContain(
      createdDeviceSchema.parse(created.body).id,
    );
    expect(
      (
        await h.call(planner, "post", `/projects/${ids.project}/templates`, {
          kind: "new",
          pattern: "aaaUlhNN",
          title: "x",
          plantCode: 2111,
          reason: "x",
          objects: ulh.objects,
        })
      ).body,
    ).toMatchObject({ code: "PATTERN" });
  });

  test("neuere Basis wird angezeigt und nur bewusst übernommen (FA-413)", async () => {
    await publish("Master V2.2.4", await variantMaster(true));
    const shown = projectTemplateSchema.parse(
      (await h.call(planner, "get", `/project-templates/${variant.id}`)).body,
    );
    expect(shown.latestBase).toMatchObject({ changes: [{ kind: "added", address: "BI01" }] });
    expect(shown.objects.map((object) => object.type)).toEqual(["AO"]);
    const rebased = projectTemplateSchema.parse(
      (
        await h.call(planner, "post", `/project-templates/${variant.id}/rebase`, {
          version: shown.version,
        })
      ).body,
    );
    // AO01 bleibt wie im Projekt geändert, AI01 bleibt entfernt, BI01 kommt aus der Basis.
    expect(
      rebased.objects.map((object) => `${object.type}${object.address} ${object.textFix}`),
    ).toEqual(["AO1 Stellsignal Ventil", "BI1 Endlage"]);
    expect(rebased.latestBase).toBeNull();
  });

  test("PR-18, FA-413 · gleich viele Katalogabfragen für wenige und viele Varianten in Prüfung und Liste", async () => {
    const endpoint = `/projects/${ids.project}/templates`;
    const controller = `/controllers/${ids.controllerB}`;
    async function useVariant(apparatus: "Vtl" | "Ver" | "Tem", position: number) {
      const basePattern = "Aaa" + apparatus + "NN";
      const template = await createTemplate(owner, { kind: "variant", basePattern });
      await h
        .call(owner, "post", controller + "/field-devices", {
          plantId: ids.plant2111,
          systemPart: apparatus === "Tem" ? "Zul" : "R03",
          apparatus,
          templatePattern: basePattern,
          projectTemplateId: template.id,
          position,
        })
        .expect(201);
      return template;
    }
    const review = () =>
      withCatalogReads(
        async () =>
          reviewStateSchema.parse(
            (await h.call(owner, "get", controller + "/review").expect(200)).body,
          ).projectTemplates,
      );
    const older = await useVariant("Vtl", 41);
    const unchanged = await useVariant("Ver", 42);
    const extended = older.objects.some((object) => object.type === "BI");
    await publish("Master mit neuer Ventilbasis", await variantMaster(!extended));
    const current = await useVariant("Vtl", 43);
    const smallReview = await review();
    const smallList = await withCatalogReads(listTemplates);
    await useVariant("Vtl", 44);
    await useVariant("Vtl", 45);
    const additional = await useVariant("Tem", 46);
    const largeReview = await review();
    const largeList = await withCatalogReads(listTemplates);
    for (const { result } of [largeList, largeReview]) {
      expect(result.find((t) => t.id === older.id)).toMatchObject({
        baseVersion: older.baseVersion,
        changes: [],
        deviceCount: 1,
        latestBase: {
          version: current.baseVersion,
          changes: [{ kind: extended ? "removed" : "added", address: "BI01" }],
        },
      });
      for (const row of [current, unchanged, additional]) {
        expect(result.find((t) => t.id === row.id)).toMatchObject({
          baseVersion: row.baseVersion,
          latestBase: null,
          changes: [],
          deviceCount: 1,
        });
      }
    }
    expect(largeReview.result).toHaveLength(smallReview.result.length + 3);
    expect(largeList.result).toHaveLength(smallList.result.length + 3);
    expect([largeReview.reads, largeList.reads]).toEqual([smallReview.reads, smallList.reads]);
    // In der Prüfung kommen die Fachregeln für den ursprünglichen und den aktuellen Katalog hinzu.
    expect(largeReview.reads).toBeLessThanOrEqual(6);
    expect(largeList.reads).toBeLessThanOrEqual(2);
    await h.call(outsider, "get", endpoint).expect(404);
  });

  test("FA-413 · eine fehlende Nachfolgevorlage lässt die gebundene Basis unverändert", async () => {
    const ordered = await createTemplate(planner, { kind: "variant", basePattern: "AaaVerNN" });
    await publish("Master ohne AaaVerNN", await masterWorkbook(referenceCatalog(true)));
    // Die jüngste Veröffentlichung des zweiten Mandanten enthält genau dieses Muster.
    const { admin, tenantB } = h.database;
    const foreign = await insertId(
      admin,
      "insert into catalog_version (tenant_id,number,label) values ($1, 999, 'Fremdkatalog')",
      [tenantB],
    );
    await admin.query(
      `insert into object_data_template (tenant_id,catalog_version_id,pattern,title,template_version,objects)
        values ($1,$2,$3,'Fremde Vorlage',999,$4)`,
      [tenantB, foreign, ordered.pattern, JSON.stringify(ordered.objects)],
    );
    await admin.query(
      "update catalog_version set status='published',published_at=now() where tenant_id=$1 and id=$2",
      [tenantB, foreign],
    );
    expect(await listTemplates()).toContainEqual(ordered);
    const missing = await h.call(planner, "post", `/project-templates/${ordered.id}/rebase`, {
      version: ordered.version,
    });
    expect(missing.status).toBe(409);
    expect(missing.body).toMatchObject({ code: "BASE_CURRENT" });
  });
});
