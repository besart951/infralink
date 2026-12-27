import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import {
  articleSchema,
  materialsView,
  materialReport,
} from "../../src/materials/materials.schemas.ts";
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
test("FA-819 T-26 · Freigaben, Quellen, Ist-Mengen, Projekt- und Phasenrechte, unveränderlicher Auszug", async () => {
  const {
    owner: { agent: owner },
    member,
    projectId,
    controllerId,
    device,
  } = await engineeringProject(h);
  const { agent: editor } = await member("plan", "planner", "edit");
  const { agent: reader } = await member("leser", "planner", "read-only");
  const { agent: firm } = await member("firma", "contractor", "edit");
  const { agent: other } = await member("fremd", "contractor");
  const path = "/projects/" + projectId + "/materials",
    release = path + "/articles";
  const def = {
    manufacturer: "Beispiel",
    model: "Klemme",
    number: "K1",
    unit: "Stk.",
    datasheet: "Quelle 1",
    supplier: "Beispiel",
    priceReference: "EK-1",
    accessories: [],
    alternatives: [],
  };
  const body = { previousId: null, confirmed: true, definition: def };
  await h.call(other, "get", path).expect(404);
  await h.call(editor, "post", release, body).expect(403);
  await h.call(owner, "post", release, { ...body, confirmed: false }).expect(400);
  const k = articleSchema.parse((await h.call(owner, "post", release, body).expect(201)).body);
  await h.call(owner, "post", release, body).expect(409);
  const motor = {
    ...def,
    model: "Ventil",
    number: "V1",
    accessories: [{ articleId: k.id, quantity: 2000 }],
  };
  await h
    .call(owner, "post", release, { ...body, definition: { ...motor, alternatives: [k.id] } })
    .expect(422);
  const v = articleSchema.parse(
    (await h.call(owner, "post", release, { ...body, definition: motor }).expect(201)).body,
  );
  const next = { ...body, previousId: k.id, definition: { ...def, datasheet: "Neue Quelle" } };
  const both = await Promise.all([
    h.call(owner, "post", release, next),
    h.call(owner, "post", release, next),
  ]);
  expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const moduleId = crypto.randomUUID();
  await h.database.admin.query(
    "insert into hardware_plan (tenant_id,controller_id,created_by,modules,needs) values($1,$2,$3,$4,'[]')",
    [
      h.tenant,
      controllerId,
      crypto.randomUUID(),
      JSON.stringify([
        {
          id: moduleId,
          label: "Prüfmodul",
          slot: "01",
          channels: [
            {
              id: crypto.randomUUID(),
              code: "E1",
              kind: "AI",
              reserve: true,
              terminal: "X1",
              connection: "",
              target: null,
            },
          ],
        },
      ]),
    ],
  );
  const view = async () =>
    materialsView.parse((await h.call(editor, "get", path).expect(200)).body);
  const planId = crypto.randomUUID();
  const open = { id: "p1", page: 1, bmk: "A1", label: "Antrieb" };
  const linked = [{ positionId: "p2", deviceId: device.id }];
  const insertPlan = (id: string, positions: Array<typeof open>) =>
    h.database.admin.query(
      "insert into project_schematic (id,tenant_id,project_id,file_name,original,drawing,links) values ($1,$2,$3,'Schema.pdf',$4,$5,$6)",
      [
        id,
        h.tenant,
        projectId,
        Buffer.from("%PDF-"),
        JSON.stringify({ positions }),
        JSON.stringify(linked),
      ],
    );
  const bound = { ...open, id: "p2", bmk: "V1" };
  await insertPlan(planId, [open, bound]);
  await insertPlan(crypto.randomUUID(), [bound]);
  const data = await view();
  expect(data.sources.filter((s) => s.kind === "device" && s.id === device.id)).toHaveLength(1);
  const positions = data.sources.filter((s) => s.kind === "plan");
  expect(positions).toHaveLength(1);
  expect(positions[0]?.label).toContain("A1");
  expect(data).toMatchObject({ canEdit: true, canPublish: false, report: null, history: [] });
  expect(data.articles).toHaveLength(3);
  const source = data.sources.find((x) => x.kind === "device" && x.id === device.id);
  const module = data.sources.find((x) => x.kind === "module" && x.controllerId === controllerId);
  if (!source || !module) {
    throw Error("Projektquellen fehlen");
  }
  expect(source.label).toContain("R03Vtl14");
  const line = {
    id: crypto.randomUUID(),
    articleId: v.id,
    choiceId: null,
    quantity: 1000,
    source,
    stage: "confirmed",
    accessories: [k.id],
    note: "",
  };
  const extra = {
    ...line,
    id: crypto.randomUUID(),
    source: module,
    quantity: 3000,
    articleId: k.id,
    accessories: [],
    stage: "estimated",
  };
  const save = { name: "Montage", version: 0, lines: [line, extra] };
  await h.call(firm, "put", path, save).expect(403);
  await h.call(reader, "put", path, save).expect(403);
  await h.call(other, "put", path, save).expect(404);
  await h
    .call(editor, "put", path, {
      ...save,
      lines: [{ ...line, source: { ...source, id: controllerId } }],
    })
    .expect(409);
  await h
    .call(editor, "put", path, { ...save, lines: [{ ...line, articleId: device.id }] })
    .expect(422);
  if (!positions[0]) {
    throw Error("Offene Planposition fehlt");
  }
  const estimate = { ...extra, source: positions[0] };
  await h
    .call(editor, "put", path, { ...save, lines: [{ ...estimate, stage: "confirmed" }] })
    .expect(422);
  await h.database.admin.query(
    "update project_schematic set links=$2,version=version+1 where id=$1",
    [planId, JSON.stringify([...linked, { positionId: "p1", deviceId: device.id }])],
  );
  await h.call(editor, "put", path, { ...save, lines: [estimate] }).expect(409);
  expect((await view()).sources.filter((s) => s.kind === "plan")).toHaveLength(0);
  const pair = await Promise.all([
    h.call(editor, "put", path, save),
    h.call(owner, "put", path, save),
  ]);
  expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const first = materialReport.parse(
    (await h.call(owner, "get", path + "/history/1").expect(200)).body,
  );
  expect(first.totals.find((t) => t.article.id === k.id)).toMatchObject({
    confirmed: 2000,
    estimated: 3000,
    manual: 0,
    article: { version: 1 },
  });
  expect((await view()).history).toHaveLength(1);
  await h.call(reader, "get", path + "/history/1").expect(403);
  const read = materialsView.parse((await h.call(reader, "get", path).expect(200)).body);
  expect(read.history).toEqual([]);
  expect(read.report).toEqual(first);
  await h
    .call(editor, "put", path, { ...save, version: 1, name: "Stand B", lines: [line] })
    .expect(200);
  expect(
    materialReport.parse((await h.call(owner, "get", path + "/history/1").expect(200)).body),
  ).toEqual(first);
  await h.database.admin.query("update project set phase='phase-5' where id=$1", [projectId]);
  await h.call(editor, "put", path, { ...save, version: 2 }).expect(403);
  await h.database.admin.query("update field_device set version=version+1 where id=$1", [
    device.id,
  ]);
  expect((await h.call(editor, "get", path + "?brief=true").expect(200)).body).toMatchObject({
    stale: 1,
  });
  await h.call(firm, "put", path, { ...save, version: 2 }).expect(409);
  const batch = {
    ...save,
    version: 2,
    lines: Array.from({ length: 600 }, (_, i) => ({
      ...line,
      id: crypto.randomUUID(),
      source: null,
      stage: "manual",
      note: "Klemmensatz " + (i + 1),
    })),
  };
  expect(JSON.stringify(batch).length).toBeGreaterThan(102_400);
  const third = materialReport.parse((await h.call(firm, "put", path, batch).expect(200)).body);
  expect(third.totals.find((t) => t.article.id === k.id)?.manual).toBe(1_200_000);
  const paged = materialsView.parse((await h.call(editor, "get", path).expect(200)).body);
  expect(paged.report?.lines).toHaveLength(200);
  const brief = materialsView.parse(
    (await h.call(reader, "get", path + "?brief=true").expect(200)).body,
  );
  expect(brief).toMatchObject({ report: { version: 3, lines: [] }, sources: [], articles: [] });
  const second = materialsView.parse(
    (await h.call(editor, "get", path + "?offset=200").expect(200)).body,
  );
  expect(second.report?.lines).toEqual(batch.lines.slice(200, 400));
  const preview = path + "/preview?tab=Positionen";
  await h.call(other, "get", preview).expect(404);
  await h.call(editor, "get", preview + "&offset=-1").expect(400);
  await h.call(reader, "get", preview + "&version=1").expect(403);
  await h.call(reader, "get", preview + "&before=1").expect(403);
  const table = (await h.call(reader, "get", preview + "&offset=40").expect(200)).body;
  expect(table).toMatchObject({
    report: { version: 3 },
    sheets: [{ rows: [] }, { count: 1200, offset: 40 }, { rows: [] }],
  });
  const saved = (await h.call(owner, "get", preview + "&file=true&before=1").expect(200)).body;
  expect(saved).toMatchObject({
    report: { version: 3 },
    before: 1,
    sheets: [{ name: "Material" }, { count: 1200 }, { name: "Mengenänderung" }, { name: "Stand" }],
  });
  await h.database.admin.query("update project set status='closed',closed_at=now() where id=$1", [
    projectId,
  ]);
  await h.call(editor, "get", path).expect(404);
  const archived = materialsView.parse((await h.call(owner, "get", path).expect(200)).body);
  expect(archived).toMatchObject({ canEdit: false, sources: [], report: { version: 3 } });
  for (const table of ["audit_log", "domain_event"]) {
    const changes = await h.database.admin.query(
      "select entity_id from " + table + " where entity in ('article','material_report')",
    );
    expect(changes.rows).toHaveLength(6);
  }
});
