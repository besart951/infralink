import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { asTenant } from "../db/database.fixture.ts";
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
test("FA-816 PR-20 T-23 · SPS-Bedarf, Version, Zuordnung, Rechte und Sperrstatus sind verbindlich", async () => {
  const {
    owner: { agent: owner },
    member,
    controllerPath,
    controllerId,
    device,
  } = await engineeringProject(h);
  const { agent: reader } = await member("lesen", "planner", "read-only");
  const { agent: planner } = await member("plan", "planner", "edit");
  const { agent: outsider } = await member("fremd", "contractor");
  const url = controllerPath + "/hardware";
  const view = z.object({
    version: z.int(),
    sourceKey: z.string(),
    canEdit: z.boolean(),
    needs: z.array(z.object({ id: z.uuid(), name: z.string(), counts: z.object({ AO: z.int() }) })),
  });
  const data = view.parse((await h.call(planner, "get", url).expect(200)).body);
  expect(data).toMatchObject({
    version: 0,
    canEdit: true,
    needs: [{ name: "B015_228_2111_BAA_R03Vtl14_AO01", counts: { AO: 1 } }],
  });
  const point = data.needs.at(0);
  if (!point) {
    throw Error("Bedarf fehlt");
  }
  const channel = {
    id: "79b126b6-2399-439b-a986-660e55e65a88",
    code: "1",
    terminal: "X01",
    connection: "Stellsignal",
    kind: "AO",
    reserve: false,
    target: { objectId: point.id, kind: "AO", ordinal: 1 },
  };
  const module = {
    id: "21d8293e-036e-45ca-a4a9-3c8761fee46c",
    slot: "01",
    label: "Analog",
    channels: [channel],
  };
  const body = { version: data.version, sourceKey: data.sourceKey, modules: [module] };
  await h.call(outsider, "get", url).expect(404);
  await h.call(reader, "put", url, body).expect(403);
  await h.call(owner, "put", url, { ...body, sourceKey: "0".repeat(64) }).expect(409);
  for (const channels of [
    [{ ...channel, kind: "DO" }],
    [{ ...channel, target: { ...channel.target, objectId: device.id } }],
    [{ ...channel, reserve: true }],
    [{ ...channel, target: { ...channel.target, ordinal: 2 } }],
    [channel, { ...channel, id: device.id, code: "2", terminal: "X02" }],
    [channel, { ...channel, code: "3", terminal: "X03", target: null }],
  ]) {
    await h.call(planner, "put", url, { ...body, modules: [{ ...module, channels }] }).expect(422);
  }
  const responses = await Promise.all([
    h.call(planner, "put", url, body),
    h.call(owner, "put", url, body),
  ]);
  expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  expect((await h.call(reader, "get", url).expect(200)).body).toMatchObject({
    version: 1,
    canEdit: false,
    modules: [module],
  });
  await h.call(reader, "get", url + "/history").expect(403);
  expect((await h.call(owner, "get", url + "/history").expect(200)).body).toMatchObject([
    { version: 1 },
  ]);
  const admin = h.database.admin;
  await admin.query("update bacnet_object set hw_ao=0 where id=$1", [point.id]);
  const now = view.parse((await h.call(owner, "get", url).expect(200)).body);
  expect(now.sourceKey).not.toEqual(data.sourceKey);
  await h.call(owner, "put", url, { ...body, version: 1 }).expect(409);
  await h.call(owner, "put", url, { ...body, version: 1, sourceKey: now.sourceKey }).expect(422);
  expect((await h.call(reader, "get", url).expect(200)).body).toMatchObject({ previousNames: {} });
  await admin.query("update bacnet_object set hw_ao=1 where id=$1", [point.id]);
  const restored = (await h.call(owner, "get", url).expect(200)).body;
  expect(restored).toMatchObject({ expiredPoints: [point.id + "/AO/1"] });
  const key = view.parse(restored).sourceKey;
  expect(key).not.toEqual(data.sourceKey);
  await h.call(owner, "put", url, { ...body, version: 1, sourceKey: key }).expect(422);
  expect((await h.call(owner, "get", url + "/history/1").expect(200)).body).toMatchObject({
    canEdit: false,
    expiredPoints: [],
    modules: [module],
  });
  const release = {
    version: 1,
    sourceKey: key,
    modules: [{ ...module, channels: [{ ...channel, target: null }] }],
  };
  await h.call(planner, "put", url, release).expect(200);
  await admin.query("update sps_controller set status='review-phase-3' where id=$1", [
    controllerId,
  ]);
  await h.call(owner, "put", url, { ...release, version: 2 }).expect(403);
  expect((await admin.query("select version from hardware_plan order by version")).rows).toEqual([
    { version: 1 },
    { version: 2 },
  ]);
  expect(
    (await admin.query("select count(*)::int n from domain_event where entity='hardware_plan'"))
      .rows,
  ).toEqual([{ n: 2 }]);
  expect(
    await asTenant(
      h.database,
      point.id,
      async (c) => (await c.query("select id from hardware_plan")).rowCount,
    ),
  ).toBe(0);
}, 60_000);
