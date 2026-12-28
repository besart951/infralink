import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import { download, finished } from "../support/export-job.ts";
import { asTenant } from "../db/database.fixture.ts";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h?.stop();
});

test("T-34 · FA-825 · Nur Bauherr/MTE prüft die freigegebene Lieferung und erhält den geschützten Verlauf", async () => {
  const { member, controllerPath, owner, controllerId } = await engineeringProject(h);
  const planner = await member("planer", "planner", "edit");
  const builder = await member("ausfuehrung", "contractor", "edit");
  const stranger = await member("aussen", "contractor");
  const admin = h.database.admin;
  const ede = controllerPath + "/ede";
  const path = ede + "/1/gms";
  const identity = { controller: "BAA", deviceInstance: 1_501_228 };
  const object = { objectName: "B015_228_2111_BAA_R03Vtl14_AO01", type: "AO", instanceNumber: 27 };
  const encode = (items: Array<unknown>) =>
    Buffer.from(JSON.stringify({ ...identity, objects: items }));
  const upload = (task: string) =>
    h
      .upload(owner.agent, controllerPath + "/instances/" + task, encode([object]))
      .field("source", JSON.stringify({ kind: "sps", revision: "T-34", confirmed: true }));
  const token = z.object({ fingerprint: z.string().length(64) });
  const proof = token.parse((await upload("preview").expect(200)).body);
  await upload("apply")
    .field("decision", JSON.stringify({ ...proof, choice: { kind: "bulk" } }))
    .expect(201);
  const { checksum } = z
    .object({ checksum: z.string() })
    .parse((await h.call(planner.agent, "post", ede, { previous: 0 }).expect(201)).body);
  const { assignments } = z
    .object({
      assignments: z.array(
        z.object({
          objectName: z.string(),
          type: z.string(),
          instanceNumber: z.number(),
          stateTexts: z.array(z.string()),
          unitCode: z.number().nullable(),
        }),
      ),
    })
    .parse((await h.call(owner.agent, "get", ede + "/1").expect(200)).body);
  const expected = assignments[0];
  if (!expected) {
    throw Error("Soll fehlt");
  }
  const actual = encode([expected]);
  const different = {
    ...expected,
    objectName: "GMS-Test-Umbenennung",
    stateTexts: ["Testzustand"],
    unitCode: expected.unitCode === 62 ? null : 62,
  };
  const mismatch = encode([different]);
  const send = (user: typeof owner, file: Buffer, decision?: unknown) => {
    const req = h.upload(user.agent, path + (decision ? "" : "/preview"), file);
    return decision ? req.field("decision", JSON.stringify(decision)) : req;
  };
  await send(owner, actual).expect(409);
  await h.call(owner.agent, "post", ede + "/1/release", { checksum, confirm: true }).expect(201);
  await h.call(stranger.agent, "get", path).expect(404);
  for (const role of [planner, builder]) {
    await h.call(role.agent, "get", path).expect(403);
    await send(role, actual).expect(403);
  }
  await admin.query(
    "update bacnet_object set instance_number=42,version=version+1 where controller_id=$1",
    [controllerId],
  );
  const good = await send(owner, actual).expect(200);
  expect(good.body).toMatchObject({
    summary: { ok: true, expected: 1, actual: 1 },
    differences: [],
    checksum,
  });
  expect(good.headers["cache-control"]).toContain("no-store");
  for (const bad of [
    encode([object]),
    encode([expected, expected]),
    Buffer.from(actual.toString().replace('"BAA"', '"AAA"')),
    Buffer.from(actual.toString().replace("1501228", "1502228")),
    Buffer.from(actual.toString().replace('"unitCode":', '"unitCode":1,"unitCode":')),
  ]) {
    await send(owner, bad).expect(422);
  }
  expect((await send(owner, encode([])).expect(200)).body).toMatchObject({
    summary: { ok: false, missing: 1 },
  });
  const many = encode([
    expected,
    ...Array.from({ length: 52 }, (_, i) => ({
      ...expected,
      instanceNumber: 100 + i,
      objectName: "Test-" + i,
    })),
  ]);
  const first = await send(owner, many).expect(200);
  expect(first.body).toMatchObject({ summary: { extra: 52 }, total: 52, offset: 0 });
  expect(
    z.object({ differences: z.array(z.unknown()) }).parse(first.body).differences,
  ).toHaveLength(50);
  expect(first.text).not.toContain("Test-50");
  const last = await send(owner, many).query({ offset: 50 }).expect(200);
  expect(last.body).toMatchObject({
    ...token.parse(first.body),
    summary: { extra: 52 },
    total: 52,
    offset: 50,
    differences: [{ objectName: "Test-50" }, { objectName: "Test-51" }],
  });
  await send(owner, many).query({ offset: -1 }).expect(400);
  const fail = await send(owner, mismatch).expect(200);
  expect(fail.body).toMatchObject({
    summary: { ok: false, names: 1, units: 1, stateTexts: 1 },
    differences: [
      {
        type: "AO",
        instanceNumber: 27,
        changes: [
          { field: "name", actual: different.objectName },
          { field: "unit" },
          { field: "states", actual: different.stateTexts },
        ],
      },
    ],
  });
  const record = {
    ...token.parse(fail.body),
    mode: "local",
    reference: "TEST-2026/17",
    confirm: true,
  };
  await send(planner, mismatch, record).expect(403);
  for (const bad of [
    { confirm: false },
    { mode: "integrator" },
    { reference: "" },
    { reference: "https://person@ablage.example/secret?token=33" },
    { reference: "../datei" },
    { reference: "ablage.example/s/abc123" },
  ]) {
    await send(owner, mismatch, { ...record, ...bad }).expect(422);
  }
  await send(owner, actual, record).expect(409);
  expect((await h.call(owner.agent, "get", path).expect(200)).body).toEqual([]);
  const competed = await Promise.all([
    send(owner, mismatch, record),
    send(owner, mismatch, record),
  ]);
  expect(competed.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  await send(owner, actual, { ...record, ...token.parse(good.body) }).expect(409);
  const fresh = token.parse((await send(owner, actual).expect(200)).body);
  const retry = {
    ...fresh,
    mode: "integrator",
    protocol: true,
    reference: "DMS-2026-18",
    confirm: true,
  };
  await send(owner, actual, retry).expect(201);
  const history = await h.call(owner.agent, "get", path).expect(200);
  expect(history.body).toMatchObject([
    {
      mode: "integrator",
      reference: retry.reference,
      version: 2,
      checksum,
      extractChecksum: createHash("sha256").update(actual).digest("hex"),
      summary: { ok: true },
    },
    {
      mode: "local",
      reference: record.reference,
      version: 1,
      checksum,
      extractChecksum: createHash("sha256").update(mismatch).digest("hex"),
      summary: { ok: false, names: 1, stateTexts: 1, units: 1 },
    },
  ]);
  const saved = await admin.query("select * from ede_comparison where controller_id=$1", [
    controllerId,
  ]);
  expect(saved.rows).toHaveLength(2);
  for (const text of [history.text, JSON.stringify(saved.rows)]) {
    expect(text).not.toContain(different.objectName);
    expect(text).not.toContain("Testzustand");
    expect(text).not.toContain("differences");
  }
  expect(
    (
      await asTenant(h.database, h.database.tenantB, (client) =>
        client.query("select * from ede_comparison"),
      )
    ).rows,
  ).toHaveLength(0);
  for (const statement of ["delete from ede_comparison", "update ede_comparison set version=55"]) {
    await expect(
      asTenant(h.database, h.tenant, (client) => client.query(statement)),
    ).rejects.toMatchObject({ code: "42501" });
  }
  const events = await admin.query("select * from domain_event where entity='ede_comparison'");
  expect(events.rows).toHaveLength(2);
  for (const event of events.rows) {
    expect(event).toMatchObject({ visibility: "owner", visibility_id: null });
  }
  expect(JSON.stringify(events.rows)).not.toContain(retry.reference);
  expect(JSON.stringify(events.rows)).not.toContain(different.objectName);
  // Kapitel 7.5 · Lieferung und Prüfhistorie sind Teil des vollständigen Mandantenexports.
  await h.call(owner.agent, "post", "/tenant/exports").expect(403);
  await admin.query("update tenant_member set is_admin=true where tenant_id=$1 and user_id=$2", [
    h.tenant,
    owner.id,
  ]);
  const job = await finished(
    h,
    owner.agent,
    exportJobSchema.parse((await h.call(owner.agent, "post", "/tenant/exports").expect(201)).body),
  );
  const text = (await download(h, owner.agent, job)).content.toString("utf8");
  expect(text).not.toContain(different.objectName);
  expect(text).not.toContain("Testzustand");
  const doc = z
    .object({
      instanceImports: z.array(z.object({ revision: z.string() })),
      edeDeliveries: z.array(z.object({ checksum: z.string(), archiveBase64: z.string() })),
      edeApprovals: z.array(z.object({ version: z.number() })),
      edeComparisons: z.array(z.object({ reference: z.string() })),
    })
    .parse(JSON.parse(text));
  expect(doc.instanceImports).toEqual([{ revision: "T-34" }]);
  expect(doc.edeApprovals).toEqual([{ version: 1 }]);
  expect(doc.edeComparisons.map((c) => c.reference).sort()).toEqual(
    [retry.reference, record.reference].sort(),
  );
  expect(doc.edeDeliveries).toHaveLength(1);
  const archive = Buffer.from(doc.edeDeliveries[0]?.archiveBase64 ?? "", "base64");
  expect(createHash("sha256").update(archive).digest("hex")).toBe(checksum);
}, 60_000);
