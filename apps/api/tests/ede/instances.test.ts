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

test("T-32 · FA-823 · PR-12 · Vorschau, Sperren, Rechte und unveränderliche Herkunft pro BACnet-Objekt", async () => {
  const { member, controllerPath, controllerId, device, owner, plantId } =
    await engineeringProject(h);
  const path = controllerPath + "/instances";
  const planner = await member("planung", "planner", "edit");
  const reader = await member("leser", "planner", "read-only");
  const other = await member("extern", "contractor");
  const builder = await member("bauausfuehrung", "contractor", "edit");
  const { admin } = h.database;
  await h
    .call(owner.agent, "post", controllerPath + "/field-devices", {
      plantId,
      systemPart: "R03",
      apparatus: "Vtl",
      templatePattern: "AaaVtlNN",
      position: 15,
      roomNumber: "1-146",
    })
    .expect(201);
  const name = "B015_228_2111_BAA_R03Vtl14_AO01";
  const second = name.replace("Vtl14", "Vtl15");
  const input = {
    controller: "BAA",
    deviceInstance: 1_501_228,
    objects: [
      { objectName: name, type: "AO", instanceNumber: 27 },
      { objectName: second, type: "AO", instanceNumber: 28 },
    ],
  };
  const file = Buffer.from(JSON.stringify(input));
  const origin = { kind: "engineering", revision: "Programmierstand 8", confirmed: true };
  const exact = { kind: "bulk" };
  const send = (who: typeof owner, body: Buffer, decision?: unknown, source = origin) => {
    const pending = h
      .upload(who.agent, path + (decision ? "/apply" : "/preview"), body)
      .field("source", JSON.stringify(source));
    return decision ? pending.field("decision", JSON.stringify(decision)) : pending;
  };
  const view = z.object({
    fingerprint: z.string().length(64),
    checksum: z.string().length(64),
    rows: z.array(z.object({ state: z.string() })),
  });
  const ledger = async () =>
    z
      .object({
        total: z.number(),
        confirmed: z.number(),
        history: z.array(
          z.object({
            version: z.int(),
            revision: z.string(),
            checksum: z.string(),
            count: z.number(),
          }),
        ),
      })
      .parse((await h.call(owner.agent, "get", path).expect(200)).body);
  await h.call(reader.agent, "get", path).expect(403);
  await h.call(other.agent, "get", path).expect(404);
  await send(reader, file).expect(403);
  await send(other, file).expect(404);
  await send(builder, file).expect(403);
  await send(planner, file, undefined, { ...origin, confirmed: false }).expect(422);
  await send(planner, Buffer.from("nicht JSON")).expect(422);
  await send(
    planner,
    Buffer.from(
      JSON.stringify({ ...input, objects: [{ ...input.objects[0], instanceNumber: 4_194_303 }] }),
    ),
  ).expect(422);
  expect(await ledger()).toEqual({ total: 2, confirmed: 0, history: [] });
  const plan = view.parse((await send(planner, file).expect(200)).body);
  await send(planner, file, { fingerprint: plan.fingerprint, choice: exact }).expect(403);
  for (const [objects, states] of [
    [[{ objectName: name, type: "BI", instanceNumber: 27 }], ["wrong-type"]],
    [
      [input.objects[0], input.objects[0]],
      ["duplicate", "duplicate"],
    ],
    [
      [input.objects[0], { objectName: second, type: "AO", instanceNumber: 27 }],
      ["duplicate", "duplicate"],
    ],
    [[{ objectName: name.replace("BAA", "AAA"), type: "AO", instanceNumber: 27 }], ["foreign"]],
    [
      [
        {
          objectName: name.replace("AO01", "BI01").replace("Vtl14", "Vtl17"),
          type: "AO",
          instanceNumber: 27,
        },
      ],
      ["wrong-type"],
    ],
  ] as const) {
    const contradictory = Buffer.from(JSON.stringify({ ...input, objects }));
    const review = view.parse((await send(owner, contradictory).expect(200)).body);
    expect(review.rows.map((row) => row.state)).toEqual(states);
    await send(owner, contradictory, { fingerprint: review.fingerprint, choice: exact }).expect(
      422,
    );
    await send(owner, contradictory, {
      fingerprint: review.fingerprint,
      choice: { kind: "single", position: 1, targetName: name, reason: "Widerspruch" },
    }).expect(422);
  }
  for (const duplicate of [
    '"instanceNumber":9,"instanceNumber":27',
    String.raw`"instance\u004eumber":9,"instanceNumber":27`,
  ]) {
    await send(
      owner,
      Buffer.from(file.toString().replace('"instanceNumber":27', duplicate)),
    ).expect(422);
  }
  const beforeRoom = view.parse((await send(owner, file).expect(200)).body);
  await admin.query("update field_device set room_number='1-147',version=version+1 where id=$1", [
    device.id,
  ]);
  await send(owner, file, { fingerprint: beforeRoom.fingerprint, choice: exact }).expect(409);
  expect((await ledger()).history).toEqual([]);
  const original = view.parse((await send(owner, file).expect(200)).body);
  expect(original.rows.map((row) => row.state)).toEqual(["exact", "exact"]);
  expect((await ledger()).history).toEqual([]);
  const decision = { fingerprint: original.fingerprint, choice: exact };
  await send(owner, Buffer.concat([file, Buffer.from(" ")]), decision).expect(409);
  await send(owner, file, decision, { ...origin, revision: "Anderer Stand" }).expect(409);
  await send(builder, file, decision).expect(403);
  const foreignFile = Buffer.from(JSON.stringify({ ...input, deviceInstance: 1_500_228 }));
  const wrong = view.parse((await send(owner, foreignFile).expect(200)).body);
  expect(wrong.rows.map((row) => row.state)).toEqual(["foreign", "foreign"]);
  await send(owner, foreignFile, { fingerprint: wrong.fingerprint, choice: exact }).expect(422);
  await send(owner, foreignFile, {
    fingerprint: wrong.fingerprint,
    choice: { kind: "single", position: 1, targetName: name, reason: "Falsches Gerät" },
  }).expect(422);
  await send(reader, file, decision).expect(403);
  await admin.query("update bacnet_object set version=version+1 where object_name=$1", [name]);
  await send(owner, file, decision).expect(409);
  const current = view.parse((await send(owner, file).expect(200)).body);
  const bulk = { ...decision, fingerprint: current.fingerprint };
  await admin.query(
    "insert into field_device_lock (tenant_id,field_device_id,user_id,connection_id,expires_at) values ($1,$2,$3,'probe',now()+interval '1 minute')",
    [h.tenant, device.id, planner.id],
  );
  await send(owner, file, bulk).expect(423);
  expect((await ledger()).confirmed).toBe(0);
  await admin.query("delete from field_device_lock where field_device_id=$1", [device.id]);
  await admin.query(
    "insert into field_device_lock (tenant_id,field_device_id,user_id,connection_id,expires_at) values ($1,$2,$3,'eigener-tab',now()+interval '1 minute')",
    [h.tenant, device.id, owner.id],
  );
  const competed = await Promise.all([send(owner, file, bulk), send(owner, file, bulk)]);
  expect(competed.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  expect(
    (
      await admin.query(
        "select field_device_id,connection_id from field_device_lock where tenant_id=$1",
        [h.tenant],
      )
    ).rows,
  ).toEqual([{ field_device_id: device.id, connection_id: "eigener-tab" }]);
  await admin.query("delete from field_device_lock where field_device_id=$1", [device.id]);
  expect(await ledger()).toEqual({
    total: 2,
    confirmed: 2,
    history: [{ version: 1, revision: origin.revision, checksum: current.checksum, count: 2 }],
  });
  expect(
    (
      await admin.query(
        "select object_name, instance_number from bacnet_object where controller_id=$1 order by object_name",
        [controllerId],
      )
    ).rows,
  ).toEqual([
    { object_name: name, instance_number: 27 },
    { object_name: second, instance_number: 28 },
  ]);
  expect(
    (
      await admin.query(
        "select * from domain_event where entity='bacnet_object' and operation='bulk-update' and scope->>'controllerId'=$1",
        [controllerId],
      )
    ).rows,
  ).toHaveLength(1);
  expect(
    (
      await admin.query(
        "select * from audit_log where entity='bacnet_object' and operation='update' and actor_id=$1",
        [owner.id],
      )
    ).rows,
  ).toHaveLength(2);
  expect(
    (
      await asTenant(h.database, h.database.tenantB, (client) =>
        client.query("select * from instance_import"),
      )
    ).rows,
  ).toEqual([]);
  await expect(
    asTenant(h.database, h.tenant, (client) => client.query("delete from instance_import")),
  ).rejects.toMatchObject({ code: "42501" });
  await expect(
    asTenant(h.database, h.tenant, (client) =>
      client.query("update instance_import set version=4"),
    ),
  ).rejects.toMatchObject({ code: "42501" });
  const renamed = name.replace("R03", "R04");
  await admin.query(
    "update bacnet_object set object_name=$1,version=version+1 where object_name=$2",
    [renamed, name],
  );
  expect((await ledger()).confirmed).toBe(1);
  const next = view.parse((await send(owner, file).expect(200)).body);
  expect(next.rows.map((row) => row.state)).toEqual(["unmatched", "confirmed"]);
  const single = {
    kind: "single",
    position: 1,
    targetName: renamed,
    reason: "Abgleich mit korrigiertem Raum",
  };
  await send(owner, file, { fingerprint: next.fingerprint, choice: exact }).expect(422);
  await send(owner, file, {
    fingerprint: next.fingerprint,
    choice: { ...single, reason: " " },
  }).expect(422);
  await send(owner, file, { fingerprint: next.fingerprint, choice: single }).expect(201);
  expect((await ledger()).confirmed).toBe(2);
  expect((await h.call(owner.agent, "get", path + "/2").expect(200)).body).toMatchObject({
    assignments: [
      { sourceName: name, targetName: renamed, reason: single.reason, instanceNumber: 27 },
    ],
  });
  await h.call(reader.agent, "get", path + "/2").expect(403);
  await h
    .call(owner.agent, "post", controllerPath + "/field-devices", {
      plantId,
      systemPart: "R03",
      apparatus: "Vtl",
      templatePattern: "AaaVtlNN",
      position: 13,
      roomNumber: "1-146",
    })
    .expect(201);
  expect(await ledger()).toMatchObject({ confirmed: 2, total: 3 });
  expect(
    (await admin.query("select instance_number from bacnet_object where object_name=$1", [renamed]))
      .rows,
  ).toEqual([{ instance_number: 27 }]);
  await admin.query("update sps_controller set status='review-phase-3' where id=$1", [
    controllerId,
  ]);
  await send(owner, file).expect(403);
  await admin.query("update sps_controller set status='execution-phase-5' where id=$1", [
    controllerId,
  ]);
  await send(planner, file).expect(403);
  const recheck = view.parse((await send(builder, file).expect(200)).body);
  expect(recheck.rows.map((row) => row.state)).toEqual(["confirmed", "confirmed"]);
  const adjustment = Buffer.from(
    JSON.stringify({ ...input, objects: [{ type: "AO", objectName: second, instanceNumber: 42 }] }),
  );
  const modified = view.parse((await send(builder, adjustment).expect(200)).body);
  expect(modified.rows[0]?.state).toBe("changed");
  await send(builder, adjustment, { fingerprint: modified.fingerprint, choice: exact }).expect(422);
  await send(builder, adjustment, {
    fingerprint: modified.fingerprint,
    choice: {
      kind: "single",
      position: 1,
      targetName: second,
      reason: "Programmstand 9 im Schaltschrank abgelesen",
    },
  }).expect(201);
  expect((await h.call(owner.agent, "get", path + "/3").expect(200)).body).toMatchObject({
    assignments: [{ sourceName: second, targetName: second, previous: 28, instanceNumber: 42 }],
  });
  expect((await ledger()).confirmed).toBe(2);
  await admin.query("update sps_controller set device_instance=1502228 where id=$1", [
    controllerId,
  ]);
  expect((await ledger()).confirmed).toBe(0);
}, 60_000);
