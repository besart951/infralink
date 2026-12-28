import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { z } from "zod";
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
const hash = (content: Uint8Array) => createHash("sha256").update(content).digest("hex");

test("T-33 · FA-824 · Vier Tabellen eingefroren, Rollentrennung und Freigabe trotz fortgesetzter Planung", async () => {
  const { member, controllerPath, controllerId, owner, plantId } = await engineeringProject(h);
  const path = controllerPath + "/ede";
  const planner = await member("planer", "planner", "edit");
  const reader = await member("nurlesen", "planner", "read-only");
  const other = await member("fremd", "contractor");
  const builder = await member("ausbau", "contractor", "edit");
  const { admin } = h.database;
  const request = { previous: 0 };
  await h.call(other.agent, "get", path).expect(404);
  await h.call(reader.agent, "get", path).expect(403);
  await h.call(reader.agent, "post", path, request).expect(403);
  await h.call(builder.agent, "post", path, request).expect(403);
  expect((await h.call(planner.agent, "get", path).expect(200)).body).toMatchObject({
    canPrepare: true,
    canRelease: false,
    confirmed: 0,
    total: 1,
    deliveries: [],
    revision: null,
  });
  await h.call(owner.agent, "post", path, request).expect(422);
  const name = "B015_228_2111_BAA_R03Vtl14_AO01";
  const bind = async (objectName: string, instanceNumber: number, revision: string) => {
    const file = Buffer.from(
      JSON.stringify({
        controller: "BAA",
        deviceInstance: 1_501_228,
        objects: [{ objectName, type: "AO", instanceNumber }],
      }),
    );
    const send = (task: "preview" | "apply") =>
      h
        .upload(owner.agent, controllerPath + "/instances/" + task, file)
        .field("source", JSON.stringify({ kind: "engineering", confirmed: true, revision }));
    const { fingerprint } = z
      .object({ fingerprint: z.string() })
      .parse((await send("preview").expect(200)).body);
    await send("apply")
      .field("decision", JSON.stringify({ fingerprint, choice: { kind: "bulk" } }))
      .expect(201);
    return hash(file);
  };
  const directProof = await bind(name, 27, "SPS-Stand 9");
  // Das MS/TP-Blatt gehört zur selben Lieferung. Ein unbelegter Eintrag sperrt das gesamte Paket.
  const bus = z
    .object({ id: z.uuid(), gaDevice: z.literal("BBA") })
    .parse(
      (
        await h
          .call(owner.agent, "post", controllerPath + "/mstp-devices", { name: "Raumregler" })
          .expect(201)
      ).body,
    );
  await h
    .call(owner.agent, "post", controllerPath + "/field-devices", {
      plantId,
      mstpDeviceId: bus.id,
      systemPart: "R03",
      apparatus: "Vtl",
      templatePattern: "AaaVtlNN",
      position: 15,
      roomNumber: "1-146",
    })
    .expect(201);
  expect((await h.call(owner.agent, "get", path).expect(200)).body).toMatchObject({
    confirmed: 1,
    total: 2,
  });
  await h.call(planner.agent, "post", path, request).expect(422);
  const mstpName = "B015_228_2111_BBA_R03Vtl15_AO01";
  const busProof = await bind(mstpName, 28, "MS/TP-Stand 10");
  const revision = (number: number) =>
    admin.query(
      "insert into controller_revision(tenant_id,controller_id,number,name,status,snapshot) values($1,$2,$3,'Revision A','released-phase-3','{}')",
      [h.tenant, controllerId, number],
    );
  await revision(0);
  const simultaneous = await Promise.all([
    h.call(planner.agent, "post", path, request),
    h.call(planner.agent, "post", path, request),
  ]);
  expect(simultaneous.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const header = z
    .object({
      version: z.literal(1),
      controller: z.literal("BAA"),
      revision: z.object({ number: z.literal(0), name: z.literal("Revision A") }),
      format: z.object({
        layout: z.literal("2.3"),
        status: z.literal("proposal"),
        edition: z.literal(1),
      }),
      checksum: z.string().length(64),
      files: z
        .array(z.object({ name: z.string(), checksum: z.string().length(64), bytes: z.number() }))
        .length(4),
      count: z.literal(2),
      approval: z.null(),
    })
    .parse(simultaneous.find((r) => r.status === 201)?.body);
  const release = path + "/1/release",
    archive = path + "/1/file";
  const approve = { checksum: header.checksum, confirm: true };
  await h.call(planner.agent, "post", release, approve).expect(403);
  await h.call(builder.agent, "post", release, approve).expect(403);
  await h.call(other.agent, "post", release, approve).expect(404);
  await h.call(owner.agent, "post", release, { ...approve, confirm: false }).expect(400);
  await h.call(owner.agent, "post", release, { ...approve, checksum: "0".repeat(64) }).expect(409);
  await h.call(other.agent, "get", archive).expect(404);
  await h.call(reader.agent, "get", archive).expect(403);
  const detail = async () =>
    (await h.call(owner.agent, "get", path + "/1?limit=10&offset=0").expect(200)).body as unknown;
  expect(await detail()).toMatchObject({
    assignments: [
      { type: "AO", objectName: name, instanceNumber: 27, importVersion: 1 },
      { type: "AO", objectName: mstpName, instanceNumber: 28, importVersion: 2 },
    ],
    sources: [
      { revision: "MS/TP-Stand 10", checksum: busProof },
      { revision: "SPS-Stand 9", checksum: directProof },
    ],
  });
  const download = async () => {
    const result = await owner.agent
      .get(archive)
      .set("X-Tenant-Id", h.tenant)
      .buffer(true)
      .parse((res, cb) => {
        const portions: Array<Buffer> = [];
        res.on("data", (v: Buffer) => portions.push(v));
        res.on("end", () => cb(null, Buffer.concat(portions)));
      });
    expect(result.status).toBe(200);
    expect(result.headers["content-type"]).toContain("application/zip");
    if (!Buffer.isBuffer(result.body)) {
      throw Error("ZIP fehlt");
    }
    return result.body;
  };
  const first = await download();
  expect(hash(first)).toBe(header.checksum);
  const files = unzipSync(first);
  expect(Object.keys(files).sort()).toEqual([
    "BAA_EDE.csv",
    "BAA_ObjTypes.csv",
    "BAA_StateTexts.csv",
    "BAA_Units.csv",
  ]);
  for (const entry of header.files) {
    const bytes = files[entry.name];
    if (!bytes) {
      throw Error("Datei fehlt");
    }
    expect(hash(bytes)).toBe(entry.checksum);
    expect(bytes.length).toBe(entry.bytes);
  }
  expect(strFromU8(files["BAA_EDE.csv"] ?? new Uint8Array())).toContain(name + ";1;27;");
  expect(strFromU8(files["BAA_EDE.csv"] ?? new Uint8Array())).toContain(mstpName + ";1;28;");
  await revision(1);
  // Eine spätere Änderung darf weder den Prüfstand austauschen noch seine Freigabe umbiegen.
  await admin.query(
    "update bacnet_object set instance_number=42,version=version+1 where controller_id=$1 and object_name=$2",
    [controllerId, name],
  );
  const approvals = await Promise.all([
    h.call(owner.agent, "post", release, approve),
    h.call(owner.agent, "post", release, approve),
  ]);
  expect(approvals.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  expect((await h.call(owner.agent, "get", path).expect(200)).body).toMatchObject({
    confirmed: 1,
    revision: { number: 1, name: "Revision A" },
    deliveries: [
      { version: 1, checksum: header.checksum, approval: { author: expect.any(String) } },
    ],
  });
  expect(await download()).toEqual(first);
  expect(await detail()).toMatchObject({
    revision: { number: 0, name: "Revision A" },
    assignments: [
      { instanceNumber: 27, importVersion: 1 },
      { instanceNumber: 28, importVersion: 2 },
    ],
  });
  expect(
    (
      await admin.query(
        "select entity from domain_event where entity in ('ede_delivery','ede_approval') order by entity",
      )
    ).rows,
  ).toEqual([{ entity: "ede_approval" }, { entity: "ede_delivery" }]);
  for (const table of ["ede_delivery", "ede_approval"]) {
    expect(
      (await asTenant(h.database, h.database.tenantB, (tx) => tx.query("select * from " + table)))
        .rows,
    ).toEqual([]);
    await expect(
      asTenant(h.database, h.tenant, (tx) => tx.query("delete from " + table)),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asTenant(h.database, h.tenant, (tx) => tx.query("update " + table + " set version=2")),
    ).rejects.toMatchObject({ code: "42501" });
  }
}, 60_000);
