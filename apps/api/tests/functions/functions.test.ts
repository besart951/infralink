import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { applyFunctionBlock, bindFunctionTarget } from "@infralink/domain";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { blockSchema, functionView, reportSchema } from "../../src/functions/functions.schemas.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
test("FA-817 T-24 · Freigabe, echte Geräte, Entwurf, Archiv, parallele Bearbeitung und Projektgrenze", async () => {
  const {
    owner: { agent: owner },
    projectId,
    member,
    controllerPath,
    controllerId,
    device,
  } = await engineeringProject(h);
  const { agent: editor } = await member("plan", "planner", "edit");
  const { agent: reader } = await member("leser", "planner", "read-only");
  const { agent: other } = await member("fremd", "contractor");
  const path = controllerPath + "/functions",
    release = path + "/blocks";
  const definition = {
    name: "Ventil",
    source: "Prüfquelle 4",
    text: "Freigabe prüfen",
    parameters: [{ id: crypto.randomUUID(), label: "Stellung", unit: "%" }],
    references: [{ id: crypto.randomUUID(), label: "Ventil", point: true }],
    checks: [
      { id: crypto.randomUUID(), action: "Signal vergleichen", expected: "Entspricht der Vorgabe" },
    ],
  };
  const publish = { definition, previousId: null, confirmed: true };
  await h.call(other, "get", path).expect(404);
  await h.call(editor, "post", release, publish).expect(403);
  await h.call(owner, "post", release, { ...publish, confirmed: false }).expect(400);
  await h
    .call(owner, "post", release, { ...publish, definition: { ...definition, source: " " } })
    .expect(400);
  const block = blockSchema.parse((await h.call(owner, "post", release, publish).expect(201)).body);
  const next = {
    ...publish,
    previousId: block.id,
    definition: { ...definition, text: "Neue Freigabe" },
  };
  const pair = await Promise.all([
    h.call(owner, "post", release, next),
    h.call(owner, "post", release, next),
  ]);
  expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const view = functionView.parse((await h.call(editor, "get", path).expect(200)).body);
  expect(view).toMatchObject({
    canEdit: true,
    canPublish: false,
    project: { id: projectId },
    report: null,
  });
  expect(view.blocks.map((b) => b.version)).toEqual([2, 1]);
  const item = applyFunctionBlock(block, crypto.randomUUID());
  const body = { projectId, version: 0, items: [item] };
  await h.call(reader, "put", path, body).expect(403);
  await h.call(owner, "put", path, { ...body, projectId: controllerId }).expect(409);
  await h.call(owner, "put", path, { ...body, items: [{ ...item, references: [] }] }).expect(422);
  const saved = reportSchema.parse((await h.call(editor, "put", path, body).expect(200)).body);
  expect(saved).toMatchObject({
    version: 1,
    items: [{ text: "Freigabe prüfen", blockId: block.id }],
  });
  const point = view.devices.find((d) => d.id === device.id)?.points[0];
  if (!point) {
    throw Error("Kein Punkt");
  }
  const target = bindFunctionTarget(view.devices, device.id, point.id);
  if (!target) {
    throw Error("Ziel fehlt");
  }
  const references = item.references.map((r) => ({ ...r, target }));
  const complete = {
    ...body,
    version: 1,
    items: [
      {
        ...item,
        text: "Projektanpassung",
        references,
        parameters: item.parameters.map((p) => ({ ...p, value: "0" })),
      },
    ],
  };
  const forged = references.map((r) => ({ ...r, target: { ...target, deviceId: controllerId } }));
  await h
    .call(owner, "put", path, { ...complete, items: [{ ...item, references: forged }] })
    .expect(409);
  const updates = await Promise.all([
    h.call(owner, "put", path, complete),
    h.call(editor, "put", path, complete),
  ]);
  expect(updates.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  expect(functionView.parse((await h.call(reader, "get", path).expect(200)).body)).toMatchObject({
    history: [],
    canEdit: false,
    report: { version: 2, items: [{ references }] },
  });
  await h.call(reader, "get", path + "/history/1").expect(403);
  const full = functionView.parse((await h.call(owner, "get", path).expect(200)).body);
  expect(full.history).toHaveLength(2);
  expect(full.history.every((v) => v.by.length > 0)).toBe(true);
  expect(full.blocks.every((b) => b.approvedBy)).toBe(true);
  expect(
    functionView
      .parse((await h.call(reader, "get", path).expect(200)).body)
      .blocks.every((b) => !b.approvedBy),
  ).toBe(true);
  const log = await h.database.admin.query(
    "select old_values->>'items' as before,new_values->>'items' as after from audit_log where entity='function_report' and new_values->>'version'='2'",
  );
  expect(log.rows).toMatchObject([
    {
      before: expect.stringContaining("Freigabe prüfen"),
      after: expect.stringContaining("Projektanpassung"),
    },
  ]);
  expect(
    reportSchema.parse((await h.call(owner, "get", path + "/history/1").expect(200)).body),
  ).toEqual(saved);
  await h.database.admin.query("update bacnet_object set version=version+1 where id=$1", [
    point.id,
  ]);
  await h.call(editor, "put", path, { ...complete, version: 2 }).expect(409);
  await h.database.admin.query("update sps_controller set status='review-phase-3' where id=$1", [
    controllerId,
  ]);
  await h.call(owner, "put", path, { ...body, version: 2 }).expect(403);
  expect(
    (
      await h.database.admin.query(
        "select entity,count(*)::int n from domain_event where entity in ('function_block','function_report') group by entity order by entity",
      )
    ).rows,
  ).toEqual([
    { entity: "function_block", n: 2 },
    { entity: "function_report", n: 2 },
  ]);
}, 60_000);
