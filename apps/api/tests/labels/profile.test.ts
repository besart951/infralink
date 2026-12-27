import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
import { readSheet } from "read-excel-file/node";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import { download, finished, exportCabinet } from "../support/export-job.ts";
import { asTenant } from "../db/database.fixture.ts";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});

test("FA-815 T-22 · Freigabe verlangt Quelle, sichtbares Gerät, Vorschau, letzte Fassung und Katalogrecht", async () => {
  const {
    controllerPath,
    cabinet,
    owner: { agent: owner, id: ownerId },
    member,
    device,
    projectId,
  } = await engineeringProject(h);
  const original = async () => ({
    objects: (
      await h.database.admin.query(
        "select object_name,hw_do,hw_ao,hw_di,hw_ai from bacnet_object order by object_name",
      )
    ).rows,
    exported: await readSheet(await exportCabinet(h, owner, cabinet), "Projekt Controller BAA"),
  });
  const before = await original();
  expect(before.objects).toContainEqual(
    expect.objectContaining({ object_name: "B015_228_2111_BAA_R03Vtl14_AO01" }),
  );
  const { agent: reader } = await member("lesen", "planner", "read-only");
  const { agent: outside } = await member("fremd", "planner");
  const url = controllerPath + "/label-profiles";
  const part = { field: "position", before: "", digits: 3, required: true, literal: "" };
  const definition = {
    name: "Montage",
    purpose: "Gravur",
    scope: "project",
    source: { title: "Liste", revision: "2", location: "Blatt 3" },
    parts: [part],
  };
  const draft = {
    definition,
    projectId,
    confirmed: true,
    preview: { deviceId: device.id, version: device.version, text: "014" },
  };
  await h.call(outside, "get", url).expect(404);
  await h.call(reader, "post", url, draft).expect(403);
  await h.call(owner, "post", url, { ...draft, confirmed: false }).expect(400);
  await h
    .call(owner, "post", url, {
      ...draft,
      definition: { ...definition, source: { ...definition.source, title: "  " } },
    })
    .expect(400);
  await h.call(owner, "post", url, { ...draft, projectId: device.id }).expect(409);
  await h
    .call(owner, "post", url, { ...draft, preview: { ...draft.preview, text: "14" } })
    .expect(409);
  await h
    .call(owner, "post", url, { ...draft, preview: { ...draft.preview, version: 99 } })
    .expect(409);
  await h
    .call(owner, "post", url, {
      ...draft,
      definition: { ...definition, parts: [{ ...part, field: "bmk", digits: 0 }] },
    })
    .expect(422);
  const row = z.object({ id: z.uuid(), version: z.int(), familyId: z.uuid() });
  const first = row.parse((await h.call(owner, "post", url, draft).expect(201)).body);
  expect(first.version).toBe(1);
  const revised = {
    ...draft,
    previousId: first.id,
    definition: { ...definition, source: { ...definition.source, revision: "3" } },
  };
  await h.call(owner, "post", url, draft).expect(409);
  const both = await Promise.all([
    h.call(owner, "post", url, revised),
    h.call(owner, "post", url, revised),
  ]);
  expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const second = {
    ...draft,
    projectId: null,
    definition: { ...definition, scope: "tenant", purpose: "Kontrolle" },
  };
  await h.call(owner, "post", url, second).expect(201);
  const list = z.object({
    profiles: z.array(
      row.extend({ definition: z.object({ source: z.object({ revision: z.string() }) }) }),
    ),
  });
  const { profiles } = list.parse((await h.call(reader, "get", url).expect(200)).body);
  expect(profiles).toHaveLength(3);
  const audit = z.object({ profiles: z.array(z.object({ approvedBy: z.string().nullable() })) });
  expect(
    audit
      .parse((await h.call(reader, "get", url).expect(200)).body)
      .profiles.every((p) => p.approvedBy === null),
  ).toBe(true);
  expect(
    audit
      .parse((await h.call(owner, "get", url).expect(200)).body)
      .profiles.every((p) => p.approvedBy === "bau@engineering.example"),
  ).toBe(true);
  expect(
    profiles
      .filter((p) => p.familyId === first.familyId)
      .map((p) => [p.version, p.definition.source.revision]),
  ).toEqual([
    [2, "3"],
    [1, "2"],
  ]);
  expect(await original()).toEqual(before);
  const admin = h.database.admin;
  await admin.query("update tenant_member set is_admin=true where tenant_id=$1 and user_id=$2", [
    h.tenant,
    ownerId,
  ]);
  const requested = exportJobSchema.parse(
    (await h.call(owner, "post", "/tenant/exports").expect(201)).body,
  );
  const file = await download(h, owner, await finished(h, owner, requested));
  const report = z
    .object({ labelProfiles: z.array(row.extend({ approvedBy: z.uuid() })) })
    .parse(JSON.parse(file.content.toString("utf8")));
  expect(report.labelProfiles).toHaveLength(3);
  expect(report.labelProfiles).toContainEqual({ ...first, approvedBy: ownerId });
  expect(
    (await admin.query("select version,bmk from field_device where id=$1", [device.id])).rows,
  ).toEqual([{ version: device.version, bmk: null }]);
  expect(
    (await admin.query("select count(*)::int n from domain_event where entity='label_profile'"))
      .rows,
  ).toEqual([{ n: 3 }]);
  await expect(
    asTenant(h.database, h.tenant, (client) => client.query("delete from label_profile")),
  ).rejects.toMatchObject({ code: "42501" });
  await expect(
    asTenant(h.database, h.tenant, (client) => client.query("update label_profile set version=3")),
  ).rejects.toMatchObject({ code: "42501" });
  expect(
    await asTenant(
      h.database,
      device.id,
      async (client) => (await client.query("select id from label_profile")).rowCount,
    ),
  ).toBe(0);
  await admin.query("delete from project_control_cabinet where project_id=$1", [projectId]);
  expect(list.parse((await h.call(owner, "get", url).expect(200)).body).profiles).toHaveLength(1);
  await h.call(reader, "get", url).expect(404);
}, 60_000);
