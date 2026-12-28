import { expect, afterAll, beforeAll, test } from "vite-plus/test";
import { CHECKS } from "@infralink/domain";
import type { PilotAction } from "@infralink/domain";
import { waitForConcurrentWrite } from "../support/concurrent-write.ts";
import { start, authorizedPilot, load, proof, decision } from "@infralink/domain/testing/pilot";
import { z } from "zod";
import { journalSchema } from "../../src/pilot/pilot.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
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

const encode = (objects: Array<unknown>) =>
  Buffer.from(JSON.stringify({ controller: "AAA", deviceInstance: 1_500_228, objects }));

test("FA-827 · T-36 · Die API verweigert eine positive Gesamtbewertung ohne passendes T-12-Ergebnis", async () => {
  const { owner, projectId, plantId, cabinet } = await engineeringProject(h);
  const admin = h.database.admin;
  const id = await insertId(
    admin,
    "insert into sps_controller(tenant_id,control_cabinet_id,letter,device_instance) values ($1,$2,'A',1500228)",
    [h.tenant, cabinet],
  );
  await admin.query(
    "insert into controller_plant(tenant_id,controller_id,plant_id,control_cabinet_id) values($1,$2,$3,$4)",
    [h.tenant, id, plantId, cabinet],
  );
  const device = "/controllers/" + id;
  const api = "/projects/" + projectId + "/pilots";
  const get = async () =>
    journalSchema.parse((await h.call(owner.agent, "get", api).expect(200)).body);
  const target = z
    .object({
      cabinetId: z.uuid(),
      cabinetNumber: z.string(),
      controllers: z.array(
        z.object({ id: z.uuid(), name: z.string(), deviceInstance: z.number() }),
      ),
    })
    .parse((await get()).targets[0]);
  const send = (version: number, action: PilotAction) =>
    h.call(owner.agent, "post", api, { code: "TEST", version, action });
  const local = (version: number, action: PilotAction) =>
    h.call(owner.agent, "post", api, { code: "LOKAL", version, action });
  await local(0, { ...start, target }).expect(201);
  expect((await local(1, decision).expect(422)).body).toMatchObject({ code: "BLOCKED" });
  expect((await local(1, proof("deployment")).expect(422)).body).toMatchObject({
    code: "SIMULATION",
  });
  await send(0, { ...authorizedPilot, target }).expect(201);
  await send(1, decision).expect(422);
  await h
    .call(owner.agent, "post", device + "/field-devices", {
      plantId,
      systemPart: "R03",
      apparatus: "Vtl",
      templatePattern: "AaaVtlNN",
      position: 14,
      roomNumber: "1-146",
    })
    .expect(201);
  const data = encode([
    { objectName: "B015_228_2111_AAA_R03Vtl14_AO01", type: "AO", instanceNumber: 27 },
  ]);
  const upload = (part: string) =>
    h
      .upload(owner.agent, device + "/instances/" + part, data)
      .field("source", JSON.stringify({ kind: "sps", revision: "T-36", confirmed: true }));
  const token = z.object({ fingerprint: z.string() });
  const preview = token.parse((await upload("preview").expect(200)).body);
  await upload("apply")
    .field("decision", JSON.stringify({ ...preview, choice: { kind: "bulk" } }))
    .expect(201);
  const { checksum } = z
    .object({ checksum: z.string() })
    .parse((await h.call(owner.agent, "post", device + "/ede", { previous: 0 }).expect(201)).body);
  const ede = device + "/ede/1";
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
    .parse((await h.call(owner.agent, "get", ede).expect(200)).body);
  await h.call(owner.agent, "post", ede + "/release", { confirm: true, checksum }).expect(201);
  async function prepareComparison(items: Array<unknown>) {
    const file = encode(items);
    const checked = token.parse(
      (await h.upload(owner.agent, ede + "/gms/preview", file).expect(200)).body,
    );
    const request = h
      .upload(owner.agent, ede + "/gms", file)
      .field(
        "decision",
        JSON.stringify({
          ...checked,
          mode: "integrator",
          reference: "Beleg/T12",
          protocol: true,
          confirm: true,
        }),
      )
      .expect(201);
    return { request };
  }
  await (
    await prepareComparison(assignments)
  ).request;
  const comparison = z
    .object({ id: z.uuid(), reference: z.string(), ok: z.literal(true) })
    .parse((await get()).comparisons[0]);
  let version = 1;
  for (const key of CHECKS) {
    const entry = proof(key, comparison);
    if (key === "load") {
      await send(version, { ...entry, measurements: { ...load, importMs: 70_100 } }).expect(422);
    }
    if (key === "gms") {
      await send(version, { ...entry, comparisonId: null }).expect(422);
    }
    if (key === "security") {
      expect((await send(version, decision).expect(422)).body).toMatchObject({ code: "BLOCKED" });
    }
    await send(version, entry).expect(201);
    version++;
  }
  for (const vote of ["open", "rejected"] as const) {
    const areas = decision.areas.map((item) => (item.area === "plants" ? { ...item, vote } : item));
    expect((await send(version, { ...decision, areas }).expect(422)).body).toMatchObject({
      code: "BLOCKED",
    });
  }
  await send(version, decision).expect(201);
  // T-36 · Die Sperre der Pilotbewertung und der Nachtest von AAA benutzen dieselbe SPS.
  const { request } = await prepareComparison([]);
  const lock = await admin.connect();
  try {
    await lock.query("begin");
    await lock.query("select id from sps_controller where tenant_id=$1 and id=$2 for share", [
      h.tenant,
      id,
    ]);
    const result = await waitForConcurrentWrite(lock, request);
    expect(result.status).toBe(201);
  } finally {
    await lock.query("rollback");
    lock.release();
  }
  await send(version + 1, decision).expect(422);
  await send(version + 1, {
    ...decision,
    positive: false,
    reason: "Nachtest fehlgeschlagen",
  }).expect(201);
}, 60_000);
