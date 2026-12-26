import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
import { catalogImportReportSchema } from "../../src/catalog/catalog.schemas.ts";
import { referenceController } from "../support/reference-controller.ts";
import { master } from "../support/reference-master.ts";
import { asTenant, insertId } from "../db/database.fixture.ts";
import type { Harness } from "../support/harness.ts";
import { startHarness, WEB_ORIGIN } from "../support/harness.ts";

let h: Harness, owner: TestAgent, planner: TestAgent, reader: TestAgent, outsider: TestAgent;
let project: string, url: string;
const drawing = {
  pages: [{ capacity: 400, note: "" }],
  rooms: [],
  zones: [],
  positions: [
    {
      id: "mark-1",
      page: 1,
      x: 0.1,
      y: 0.25,
      source: { x: 0.1, y: 0.25, symbol: "T" },
      label: "Fühler",
      zoneId: null,
      bmk: "",
      signal: "",
      communication: "",
      note: "",
      estimate: { AI: null, AO: null, DI: null, DO: null },
    },
  ],
};
const file = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\ntrailer\n<< /Size 4 /Root 1 0 R >>\n%%EOF\n",
);
const idVersion = z.object({ id: z.uuid(), version: z.number() });

beforeAll(async () => {
  h = await startHarness();
  const admin = h.database.admin;
  project = await insertId(
    admin,
    "insert into project(tenant_id,name,start_date,end_date) values ($1,'Lüftung','2026-01-01','2026-12-31')",
    [h.tenant],
  );
  url = "/projects/" + project + "/schematics";
  await h.member("owner", "bau@plan.example");
  owner = await h.signIn("bau@plan.example");
  async function person(name: string, access?: string) {
    const email = name + "@test.example";
    const user = await h.member("planner", email);
    if (access) {
      await admin.query(
        "insert into project_member(tenant_id,project_id,user_id,access) values($1,$2,$3,$4)",
        [h.tenant, project, user, access],
      );
    }
    return h.signIn(email);
  }
  planner = await person("plan", "edit");
  reader = await person("leser", "read-only");
  outsider = await person("fremd");
}, 180_000);
afterAll(async () => {
  await h?.stop();
});

function upload(agent: TestAgent, bytes = file, state: unknown = drawing) {
  return h
    .call(agent, "post", url)
    .field("drawing", JSON.stringify(state))
    .attach("file", bytes, "Anlage.pdf");
}

test("FA-801 FA-804 · Chrome darf Planstand aus dem Web-Frontend abrufen und speichern", async () => {
  const path = url + "/" + project;
  for (const method of ["GET", "PUT"]) {
    await owner
      .options(path)
      .set("Origin", WEB_ORIGIN)
      .set("Access-Control-Request-Method", method)
      .set("Access-Control-Request-Headers", "x-tenant-id,content-type")
      .expect("Access-Control-Allow-Origin", WEB_ORIGIN)
      .expect("Access-Control-Allow-Credentials", "true")
      .expect(204);
  }
});

test("FA-801 T-18 · Plan vor Vergabe speichern, Original und Planstand nur im eigenen Projekt lesen", async () => {
  const created = idVersion.parse((await upload(planner).expect(201)).body);
  const path = url + "/" + created.id;
  expect((await h.call(reader, "get", path).expect(200)).body).toMatchObject({
    version: 1,
    drawing,
    canEdit: false,
  });
  expect((await h.call(owner, "get", path + "/file").expect(200)).body).toEqual(file);
  await h.call(outsider, "get", path + "/file").expect(404);
  await h.call(outsider, "get", path).expect(404);
  await upload(reader).expect(403);
  await upload(planner, Buffer.from("kein Plan")).expect(422);
  await upload(planner, file, {
    ...drawing,
    positions: [...drawing.positions, ...drawing.positions],
  }).expect(400);
  const point = { x: 0.2, y: 0.3 };
  await upload(planner, file, {
    ...drawing,
    rooms: [
      {
        name: "Raum",
        id: "room1",
        page: 1,
        outline: [point, point, point],
        supply: null,
        extract: null,
      },
    ],
  }).expect(400);
  const other = await h.call(owner, "get", path).set("X-Tenant-Id", h.database.tenantB);
  expect(other.status).toBe(403);
});

test("FA-801 · RLS sperrt Originaldatei im anderen Mandanten und selbst die Anwendungsrolle darf sie nicht ersetzen", async () => {
  const { id } = idVersion.parse((await upload(owner).expect(201)).body);
  const rows = await asTenant(h.database, h.database.tenantB, (client) =>
    client.query("select original from project_schematic where id=$1", [id]),
  );
  expect(rows.rowCount).toBe(0);
  await expect(
    asTenant(h.database, h.tenant, (client) =>
      client.query("update project_schematic set original=$1 where id=$2", [
        Buffer.from("kein PDF"),
        id,
      ]),
    ),
  ).rejects.toMatchObject({ code: "42501" });
  await upload(owner, file, { ...drawing, pages: [...drawing.pages, ...drawing.pages] }).expect(
    422,
  );
  await upload(owner, Buffer.from("%PDF-1.7\nkaputt\n%%EOF")).expect(422);
  for (const invalid of ["/Rotate 45", "/CropBox [0 0 0 0]"]) {
    await upload(
      owner,
      Buffer.from(file.toString("ascii").replace("/MediaBox", invalid + " /MediaBox")),
    ).expect(422);
  }
  await h.call(owner, "get", url).expect(200);
});

test("FA-804 FA-707 · zweiter Tab, Leser und gefälschte Herkunft können den Bearbeitungsstand nicht überschreiben", async () => {
  const { id, version } = idVersion.parse((await upload(planner).expect(201)).body);
  const path = url + "/" + id;
  const move = {
    ...drawing,
    pages: [{ capacity: { supply: 400, extract: 395 }, note: "" }],
    positions: drawing.positions.map((p) => ({
      ...p,
      x: 0.5,
      bmk: "A1",
      estimate: { ...p.estimate, DO: 0 },
    })),
  };
  await h.call(reader, "put", path).send({ version, drawing: move }).expect(403);
  await h
    .call(planner, "put", path)
    .send({
      version,
      drawing: { ...move, positions: move.positions.map((p) => ({ ...p, zoneId: "unbekannt" })) },
    })
    .expect(400);
  await h
    .call(planner, "put", path)
    .send({
      version,
      drawing: { ...move, positions: move.positions.map((p) => ({ ...p, source: null })) },
    })
    .expect(422);
  await h.call(planner, "put", path).send({ version, drawing: move, links: [] }).expect(400);
  await h
    .call(planner, "put", path)
    .send({ version, drawing: move })
    .expect(200, { id, version: 2 });
  await h.call(owner, "put", path).send({ version, drawing }).expect(409);
  expect((await h.call(owner, "get", path).expect(200)).body).toMatchObject({
    version: 2,
    canReadHistory: true,
    drawing: move,
    canEdit: true,
  });
  expect((await h.call(owner, "get", url).expect(200)).body).toMatchObject({
    canEdit: true,
    plans: expect.arrayContaining([{ id, version: 2, fileName: "Anlage.pdf" }]),
  });
  // FA-704 · Die Live-Nachricht enthält keine Feldwerte. Die Historie ist gesondert geschützt.
  const history = path + "/history";
  await h.call(reader, "get", history).expect(403);
  await h.call(outsider, "get", history).expect(404);
  const response = await h.call(planner, "get", history).expect(200);
  expect(response.body).toMatchObject({
    entries: [
      {
        version: 2,
        by: "plan@test.example",
        before: {
          "position:mark-1:bmk": '""',
          "position:mark-1:DO": "null",
          "page:1:extract": "400",
        },
        after: {
          "position:mark-1:bmk": '"A1"',
          "position:mark-1:DO": "0",
          "page:1:extract": "395",
        },
      },
      { version: 1, after: { "position:mark-1:label": '"Fühler"' } },
    ],
    next: null,
  });
  expect(JSON.stringify(response.body)).not.toContain("%PDF");
  const result = z.object({ entries: z.array(z.object({ id: z.number() })) }).parse(response.body);
  expect(
    (await h.call(owner, "get", history + "?before=" + result.entries[0]?.id).expect(200)).body,
  ).toMatchObject({ entries: [{ version: 1 }] });
  await h.call(owner, "get", history + "?before=xyz").expect(400);
  const changes = await h.database.admin.query(
    "select version,visibility from domain_event where entity='project_schematic' and entity_id=$1 order by version",
    [id],
  );
  expect(changes.rows).toEqual([
    { version: 1, visibility: "project" },
    { version: 2, visibility: "project" },
  ]);
});

test("FA-806 FA-808 PR-01 T-18 · Vorschau, Freigabe und Verknüpfung laufen atomar im richtigen Projekt", async () => {
  const admin = h.database.admin;
  const { version: catalog } = catalogImportReportSchema.parse(
    (await h.upload(owner, "/catalog-imports", await master(false), "Planprüfung")).body,
  );
  if (!catalog) {
    throw new Error("kein Katalog");
  }
  await h
    .call(owner, "post", "/catalog-versions/" + catalog.id + "/publish", {
      version: catalog.version,
    })
    .expect(200);
  const { cabinet, plant2111: plantId, controllerB: controllerId } = await referenceController(h);
  const device = {
    plantId,
    systemPart: "R03",
    apparatus: "Vtl",
    templatePattern: "AaaVtlNN",
    position: 14,
  };
  const devices = "/controllers/" + controllerId + "/field-devices";
  const previewSchema = z.object({
    previewKey: z.string().length(64),
    fieldDeviceName: z.string(),
    objects: z.array(
      z.object({
        objectName: z.string(),
        hwPoints: z.object({ DO: z.number(), AO: z.number(), DI: z.number(), AI: z.number() }),
      }),
    ),
  });
  const preview = previewSchema.parse(
    (await h.call(owner, "post", devices + "/preview", device).expect(200)).body,
  );
  const { id, version } = idVersion.parse((await upload(planner).expect(201)).body);
  const path = url + "/" + id;
  const confirm = path + "/confirm";
  const body = {
    kind: "create",
    version,
    positionId: "mark-1",
    controllerId,
    previewKey: preview.previewKey,
    device,
  };
  await h.call(owner, "post", confirm, body).expect(404);
  await admin.query(
    "insert into project_control_cabinet(tenant_id,project_id,control_cabinet_id) values ($1,$2,$3)",
    [h.tenant, project, cabinet],
  );
  await h.call(reader, "post", confirm, body).expect(403);
  await h
    .call(planner, "post", confirm, { ...body, device: { ...device, position: 15 } })
    .expect(409);
  expect((await admin.query("select id from field_device")).rowCount).toBe(0);
  const saved = idVersion
    .extend({ deviceId: z.uuid() })
    .parse((await h.call(planner, "post", confirm, body).expect(201)).body);
  expect(saved).toMatchObject({ id, version: 2 });
  await h.call(planner, "post", confirm, body).expect(409);
  await h.call(planner, "post", confirm, { ...body, version: 2 }).expect(409);
  await h
    .call(owner, "put", path, { version: 2, drawing: { ...drawing, positions: [] } })
    .expect(409);
  expect((await admin.query("select id from field_device")).rowCount).toBe(1);
  const actual = (await h.call(reader, "get", path).expect(200)).body;
  expect(actual).toMatchObject({
    links: [
      {
        positionId: "mark-1",
        kind: "create",
        confirmedBy: "plan@test.example",
        confirmedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        device: {
          id: saved.deviceId,
          name: preview.fieldDeviceName,
          plantCode: 2111,
          roomNumber: "1-146",
          templateVersion: 1,
          objects: preview.objects,
        },
      },
    ],
  });

  // Bestehende Geräte werden nur gelesen. Die Zuordnung bleibt auch bei wiederholter Bestätigung eindeutig.
  const before = (await admin.query("select * from field_device where id=$1", [saved.deviceId]))
    .rows;
  const second = idVersion.parse((await upload(owner).expect(201)).body);
  const link = url + "/" + second.id + "/confirm";
  const existing = {
    kind: "link",
    version: 1,
    positionId: "mark-1",
    deviceId: saved.deviceId,
    deviceVersion: 1,
    plantId,
    controllerId,
  };
  await h.call(planner, "post", link, { ...existing, deviceVersion: 2 }).expect(409);
  await h.call(planner, "post", link, { ...existing, plantId: project }).expect(404);
  await admin.query(
    "insert into field_device_lock (tenant_id,field_device_id,user_id,connection_id,expires_at) select $1,$2,id,'other-editor',now()+interval '1 minute' from auth_user where email='bau@plan.example'",
    [h.tenant, saved.deviceId],
  );
  await h.call(planner, "post", link, existing).expect(423);
  await admin.query(
    "delete from field_device_lock where field_device_id=$1 and connection_id='other-editor'",
    [saved.deviceId],
  );
  await h.call(planner, "post", link, existing).expect(201);
  expect((await h.call(owner, "get", url + "/" + second.id).expect(200)).body).toMatchObject({
    links: [{ kind: "link", confirmedBy: "plan@test.example", device: { id: saved.deviceId } }],
  });
  expect(
    (await admin.query("select * from field_device where id=$1", [saved.deviceId])).rows,
  ).toEqual(before);

  // FA-808 · Vorlagenneuanlage und bestehende Verknüpfung können getrennt gelöst werden.
  const objects = () =>
    admin.query("select * from bacnet_object where field_device_id=$1 order by id", [
      saved.deviceId,
    ]);
  const originalObjects = (await objects()).rows;
  const detach = { positionId: body.positionId, version: 2 };
  const unlink = path + "/unlink";
  await h.call(reader, "post", unlink, detach).expect(403);
  await h.call(outsider, "post", unlink, detach).expect(404);
  await h.call(planner, "post", unlink, { ...detach, version: 1 }).expect(409);
  await h.call(planner, "post", unlink, { ...detach, positionId: "unknown" }).expect(404);
  const race = await Promise.all([
    h.call(planner, "post", unlink, detach),
    h.call(owner, "post", unlink, detach),
  ]);
  expect(race.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  expect((await h.call(reader, "get", path).expect(200)).body).toMatchObject({
    links: [],
    version: 3,
    drawing,
  });
  const audit = await admin.query(
    "select old_values->'links' as old_links,new_values->'links' as new_links, actor_id is not null and at is not null as recorded from audit_log where entity='project_schematic' and entity_id=$1 and new_values->>'version'='3'",
    [id],
  );
  expect(audit.rows).toEqual([
    { old_links: ["mark-1 → " + saved.deviceId], new_links: [], recorded: true },
  ]);
  await h.call(planner, "post", confirm, { ...existing, version: 3 }).expect(201);
  await h.call(owner, "post", url + "/" + second.id + "/unlink", detach).expect(200);
  expect((await h.call(planner, "get", path).expect(200)).body).toMatchObject({
    version: 4,
    links: [{ kind: "link", device: { id: saved.deviceId } }],
  });
  expect((await objects()).rows).toEqual(originalObjects);
  expect(
    (await admin.query("select * from field_device where id=$1", [saved.deviceId])).rows,
  ).toEqual(before);

  // Nur bestätigte Projektvarianten dürfen in die Planung übernommen werden.
  const template = idVersion.parse(
    (
      await h
        .call(planner, "post", "/projects/" + project + "/templates", {
          kind: "variant",
          basePattern: "AaaVtlNN",
        })
        .expect(201)
    ).body,
  );
  const candidate = { ...device, position: 15, projectTemplateId: template.id };
  const post = async () =>
    previewSchema.parse(
      (await h.call(owner, "post", devices + "/preview", candidate).expect(200)).body,
    );
  const third = idVersion.parse((await upload(owner).expect(201)).body);
  const useVariant = (previewKey: string) =>
    h.call(owner, "post", url + "/" + third.id + "/confirm", {
      ...body,
      device: candidate,
      previewKey,
    });
  await useVariant((await post()).previewKey).expect(422);
  // T-18 · Die Antwort verrät weder Existenz noch Freigabestatus einer fremden Projektvorlage.
  const otherProject = await insertId(
    admin,
    "insert into project(tenant_id,name,start_date,end_date) values ($1,'Separates Vorhaben','2026-01-01','2026-12-31')",
    [h.tenant],
  );
  const otherTemplate = idVersion.parse(
    (
      await h
        .call(owner, "post", "/projects/" + otherProject + "/templates", {
          kind: "variant",
          basePattern: "AaaVtlNN",
        })
        .expect(201)
    ).body,
  );
  const foreignAttempt = async (projectTemplateId: string) => {
    const response = await h
      .call(planner, "post", url + "/" + third.id + "/confirm", {
        ...body,
        device: { ...candidate, projectTemplateId },
      })
      .expect(422);
    return z.object({ code: z.string(), message: z.string() }).parse(response.body);
  };
  const missing = await foreignAttempt(otherProject);
  expect(await foreignAttempt(otherTemplate.id)).toEqual(missing);
  await h
    .call(owner, "post", "/project-templates/" + otherTemplate.id + "/confirm", {
      version: otherTemplate.version,
    })
    .expect(200);
  expect(await foreignAttempt(otherTemplate.id)).toEqual(missing);
  await h
    .call(owner, "post", "/project-templates/" + template.id + "/confirm", {
      version: template.version,
    })
    .expect(200);
  await useVariant((await post()).previewKey).expect(201);
  expect((await admin.query("select id from field_device")).rowCount).toBe(2);
  // FA-812 · Nur ausdrücklich gewählte Verknüpfungen wechseln mit der Revision.
  const oldPlan = idVersion.parse((await revisionPdf("P1").expect(201)).body);
  const linkedPath = url + "/" + oldPlan.id;
  await h.call(planner, "post", linkedPath + "/confirm", existing).expect(201);
  const previous = { id: oldPlan.id, version: 2 };
  const newPlan = idVersion.parse((await revisionPdf("P2", previous).expect(201)).body);
  const newPath = url + "/" + newPlan.id;
  const switchPlan = (deviceVersion: number) =>
    h.call(planner, "post", newPath + "/activate", {
      version: 1,
      previous,
      choices: [],
      decisions: [
        {
          previousId: "mark-1",
          targetId: "mark-1",
          action: "match",
          corrections: true,
          link: true,
          deviceVersion,
        },
      ],
    });
  await switchPlan(2).expect(409);
  expect((await h.call(owner, "get", linkedPath).expect(200)).body).toMatchObject({
    revision: { status: "active" },
  });
  await switchPlan(1).expect(200);
  const frozen = { id: saved.deviceId, version: 1, objects: preview.objects };
  expect((await h.call(owner, "get", linkedPath).expect(200)).body).toMatchObject({
    canEdit: false,
    revision: { status: "archived" },
    links: [{ device: frozen }],
  });
  expect((await h.call(owner, "get", newPath).expect(200)).body).toMatchObject({
    revision: { status: "active" },
    links: [{ device: frozen }],
  });
  await h.call(planner, "post", linkedPath + "/unlink", { ...detach, version: 3 }).expect(409);
  // FA-813 und FA-814. Zwei aktive Pläne desselben Geräts und ein Archiv.
  const portfolio = url + "/overview";
  const occurrences = "/field-devices/" + saved.deviceId + "/schematics";
  await h.call(outsider, "get", portfolio).expect(404);
  expect((await h.call(outsider, "get", occurrences).expect(200)).body).toEqual([]);
  const sites = z
    .array(z.object({ planId: z.string(), status: z.string(), positionId: z.string() }))
    .parse((await h.call(reader, "get", occurrences).expect(200)).body);
  expect(sites.map((s) => s.planId).sort()).toEqual([id, oldPlan.id, newPlan.id].sort());
  expect(sites.find((s) => s.status === "archived")?.planId).toEqual(oldPlan.id);
  const summary = z
    .object({
      devices: z.number(),
      occurrences: z.array(z.object({ planId: z.string(), deviceId: z.string() })),
    })
    .parse((await h.call(planner, "get", portfolio).expect(200)).body);
  expect(summary.devices).toBe(2);
  expect(
    summary.occurrences
      .filter((s) => s.deviceId === saved.deviceId)
      .map((v) => v.planId)
      .sort(),
  ).toEqual([id, newPlan.id].sort());
  const review = idVersion.parse(
    (await revisionPdf("P3", { id: newPlan.id, version: 2 }).expect(201)).body,
  );
  await h.call(planner, "post", url + "/" + review.id + "/confirm", existing).expect(201);
  const result = z
    .array(z.object({ planId: z.string(), status: z.string() }))
    .parse((await h.call(reader, "get", occurrences).expect(200)).body);
  expect(result).toContainEqual({ planId: review.id, status: "review" });
  expect(JSON.stringify((await h.call(reader, "get", portfolio).expect(200)).body)).not.toContain(
    review.id,
  );
  // Heute geänderte Gerätewerte werden neben dem unveränderlichen Archiv ausgewiesen.
  await admin.query("update field_device set bmk='JETZT',version=version+1 where id=$1", [
    saved.deviceId,
  ]);
  expect((await h.call(planner, "get", linkedPath).expect(200)).body).toMatchObject({
    links: [{ device: frozen }],
    currentLinks: [{ device: { version: 2, bmk: "JETZT" } }],
  });
  await admin.query("update field_device set bmk=$2,version=1 where id=$1", [
    saved.deviceId,
    z.array(z.object({ bmk: z.string().nullable() })).parse(before)[0]?.bmk ?? null,
  ]);
  await h.call(planner, "post", newPath + "/unlink", { ...detach, version: 2 }).expect(200);
  expect((await h.call(planner, "get", path).expect(200)).body).toMatchObject({
    links: [{ device: { id: saved.deviceId } }],
  });
  // FA-814 · Der Projektabschluss beendet den Zugriff externer Projektkonten auch auf Fundstellen.
  await admin.query("update project set status='closed' where id=$1", [project]);
  try {
    await h.call(reader, "get", portfolio).expect(404);
    expect((await h.call(reader, "get", occurrences).expect(200)).body).toEqual([]);
    expect((await h.call(owner, "get", occurrences).expect(200)).body).toMatchObject(
      expect.arrayContaining([expect.objectContaining({ planId: oldPlan.id })]),
    );
  } finally {
    await admin.query("update project set status='open' where id=$1", [project]);
  }
  // Ein aus dem Projekt entfernter Schrank darf keine Ausführungsdaten mehr verraten.
  await admin.query(
    "delete from project_control_cabinet where project_id=$1 and control_cabinet_id=$2",
    [project, cabinet],
  );
  const absent = await h.call(planner, "get", path).expect(200);
  expect(absent.body).toMatchObject({ links: [{ positionId: "mark-1", device: null }] });
  expect(absent.text).not.toContain(saved.deviceId);
  const expired = await h.call(reader, "get", linkedPath).expect(200);
  expect(expired.body).toMatchObject({
    links: [{ device: frozen }],
    currentLinks: [{ device: null }],
  });
  expect((await h.call(reader, "get", occurrences).expect(200)).body).toEqual([]);
  await h.call(planner, "post", unlink, { ...detach, version: 4 }).expect(200);
  expect((await objects()).rows).toEqual(originalObjects);
  expect(
    (await admin.query("select * from field_device where id=$1", [saved.deviceId])).rows,
  ).toEqual(before);
}, 30_000);

test("FA-801 FA-806 FA-808 · abgeschlossene Projekte bleiben auch für Bauherrschaft lesend", async () => {
  const admin = h.database.admin;
  const closed = await insertId(
    admin,
    "insert into project(tenant_id,name,start_date,end_date) values($1,'Archiv','2026-01-01','2026-12-31')",
    [h.tenant],
  );
  const plans = "/projects/" + closed + "/schematics";
  const submit = () =>
    h
      .call(owner, "post", plans)
      .field("drawing", JSON.stringify(drawing))
      .attach("file", file, "Plan.pdf");
  const { id, version } = idVersion.parse((await submit().expect(201)).body);
  await admin.query("update project set status='closed' where id=$1", [closed]);
  const path = plans + "/" + id;
  expect((await h.call(owner, "get", path).expect(200)).body).toMatchObject({
    canEdit: false,
    drawing,
  });
  await h
    .call(owner, "get", path + "/file")
    .expect("Cache-Control", "private, no-store")
    .expect(200);
  await submit().expect(403);
  await h.call(owner, "put", path).send({ version, drawing }).expect(403);
  await h.call(owner, "post", path + "/unlink", { version, positionId: "mark-1" }).expect(403);
  await h
    .call(owner, "post", path + "/confirm", {
      version,
      positionId: "mark-1",
      kind: "link",
      deviceId: id,
      deviceVersion: 1,
      controllerId: id,
      plantId: id,
    })
    .expect(403);
});

function revisionPdf(
  index: string,
  parent?: { id: string; version: number },
  state: unknown = drawing,
) {
  return h
    .call(planner, "post", url)
    .field("drawing", JSON.stringify(state))
    .field(
      "revision",
      JSON.stringify({ index, number: "HLK-1", title: "Büro", trade: "Lüftung", parent }),
    )
    .attach("file", file, "Nord.pdf");
}
test("FA-809 FA-812 T-20 · Revision erst nach Prüfung aktivieren, Vorgänger eingefroren und Fälle bewusst offen", async () => {
  const a = idVersion.parse((await revisionPdf("A").expect(201)).body);
  const b = idVersion.parse((await revisionPdf("B", a).expect(201)).body);
  await revisionPdf("b", a).expect(409);
  const path = url + "/" + b.id;
  const get = async (id: string) =>
    (await h.call(planner, "get", url + "/" + id).expect(200)).body as unknown;
  expect(await get(b.id)).toMatchObject({
    revision: { index: "B", status: "review" },
    canEdit: true,
  });
  const activate = {
    previous: a,
    version: b.version,
    decisions: [{ previousId: "mark-1", action: "defer" }],
    choices: [],
  };
  await h
    .call(reader, "post", path + "/activate")
    .send(activate)
    .expect(403);
  await h
    .call(outsider, "post", path + "/activate")
    .send(activate)
    .expect(404);
  await h
    .call(owner, "post", path + "/activate")
    .send({ ...activate, decisions: [] })
    .expect(422);
  await h
    .call(owner, "put", url + "/" + a.id)
    .send({ version: a.version, drawing })
    .expect(200);
  await h
    .call(owner, "post", path + "/activate")
    .send(activate)
    .expect(409);
  expect(await get(a.id)).toMatchObject({ revision: { status: "active" } });
  const next = { ...activate, previous: { id: a.id, version: 2 } };
  await h
    .call(planner, "post", path + "/activate")
    .send(next)
    .expect(200);
  expect(await get(a.id)).toMatchObject({
    revision: { status: "archived" },
    version: 3,
    canEdit: false,
  });
  expect(await get(b.id)).toMatchObject({
    revision: { status: "active" },
    version: 2,
    cases: [{ action: "defer", previousId: "mark-1" }],
  });
  await h
    .call(owner, "put", url + "/" + a.id)
    .send({ version: 3, drawing })
    .expect(409);
  await h
    .call(owner, "post", path + "/activate")
    .send(next)
    .expect(409);
  const close = {
    version: 2,
    origin: a.id,
    previousId: "mark-1",
    targetId: "mark-1",
    note: "Symbol nachmarkiert",
  };
  await h.call(reader, "post", path + "/resolve", close).expect(403);
  await h.call(owner, "post", path + "/resolve", { ...close, targetId: "missing" }).expect(422);
  await h.call(owner, "post", path + "/resolve", close).expect(200);
  await h.call(owner, "post", path + "/resolve", close).expect(409);
  expect(await get(b.id)).toMatchObject({
    version: 3,
    cases: [{ action: "resolved", targetId: "mark-1", note: close.note }],
    links: [],
  });
}, 45_000);
