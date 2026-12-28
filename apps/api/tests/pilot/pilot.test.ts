import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { start, conflict, clarify, resume } from "@infralink/domain/testing/pilot";
import type { PilotAction } from "@infralink/domain";
import { z } from "zod";
import { PilotService } from "../../src/pilot/pilot.service.ts";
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
const targetSchema = z.object({
  cabinetId: z.uuid(),
  cabinetNumber: z.string(),
  controllers: z.array(z.object({ id: z.uuid(), name: z.string(), deviceInstance: z.number() })),
});

test("FA-826 · T-35 · Geschützte Projektprobe, Konflikt, Parallelstand und unveränderlicher Verlauf", async () => {
  const { owner, projectId, member, cabinet, plantId, controllerId } = await engineeringProject(h);
  const planner = await member("plan", "planner", "edit");
  const external = await member("extern", "contractor");
  const path = "/projects/" + projectId + "/pilots";
  const current = () => h.call(owner.agent, "get", path).expect(200);
  const { targets } = z.object({ targets: z.array(targetSchema) }).parse((await current()).body);
  expect(targets).toHaveLength(1);
  const scope = targets[0];
  if (!scope) {
    throw Error("Testschrank fehlt");
  }
  expect(scope).toMatchObject({
    cabinetId: cabinet,
    cabinetNumber: "228 1111 00",
    controllers: expect.arrayContaining([
      expect.objectContaining({ id: controllerId, name: "BAA" }),
    ]),
  });
  const open = { ...start, target: scope };
  for (const user of [planner, external]) {
    await h.call(user.agent, "get", path).expect(403);
    await h.call(user.agent, "post", path, { code: "TEST", version: 0, action: open }).expect(403);
  }
  // ADR 0024 · Eine frühere MTE-Rolle aus der Authentifizierung allein reicht nicht.
  const service = h.app.get(PilotService);
  const oldAccess = {
    tenantId: h.tenant,
    userId: planner.id,
    member: {
      userId: planner.id,
      companyId: owner.id,
      companyType: "owner" as const,
      isAdmin: true,
    },
  };
  expect(await service.read(oldAccess, projectId)).toEqual({ ok: false, error: "FORBIDDEN" });
  const saved = await service.append(oldAccess, projectId, {
    code: "ALT",
    version: 0,
    action: { ...open, contacts: [...open.contacts] },
  });
  expect(saved).toEqual({ ok: false, error: "FORBIDDEN" });
  const send = (version: number, action: PilotAction, code = "TEST") =>
    h.call(owner.agent, "post", path, { code, version, action });
  await send(0, start).expect(409);
  await send(0, { ...open, agreement: "ablage.example/freigabe" }).expect(422);
  await send(0, { ...open, control: open.b5 }).expect(422);
  await send(0, { ...open, environment: " " }).expect(400);
  await send(0, { ...open, mode: "pilot" }).expect(422);
  await send(0, { ...open, restore: "https://ablage.example?geheim" }).expect(422);
  await send(0, { ...open, control: { ...open.control, checksum: "123" } }).expect(400);
  const actual = {
    ...open,
    mode: "pilot",
    authorized: true,
    contacts: start.contacts.map(({ role }) => ({ role, reference: "Rollen/" + role })),
  } as const;
  await send(0, actual, "PILOT").expect(201);
  const entered = await send(0, open).expect(201);
  expect(entered.body).toMatchObject({
    code: "TEST",
    version: 1,
    action: { mode: "local", target: scope },
  });
  const other = await h.database.admin.query<{ id: string }>(
    "insert into project (tenant_id, name, start_date, end_date) values ($1,'Zweites Projekt','2026-12-01','2026-12-31') returning id",
    [h.tenant],
  );
  const otherPath = "/projects/" + other.rows[0]?.id + "/pilots";
  expect((await h.call(owner.agent, "get", otherPath).expect(200)).body).toMatchObject({
    entries: [],
    targets: [],
  });
  expect(
    (
      await h
        .call(owner.agent, "post", otherPath, { code: "TEST", version: 0, action: open })
        .expect(409)
    ).body,
  ).toMatchObject({ code: "TARGET_CHANGED" });
  const outcomes = await Promise.all([send(1, conflict), send(1, conflict)]);
  expect(outcomes.map((o) => o.status).sort((a, b) => a - b)).toEqual([201, 409]);
  await send(2, resume).expect(422);
  await send(2, clarify).expect(201);
  await send(3, clarify).expect(422);
  await send(3, { ...resume, retest: "../privat" }).expect(422);
  // FA-826 · Auch eine Wiederaufnahme muss sich auf dieselben Steuerungen beziehen.
  const original = scope.controllers.find((item) => item.id === controllerId);
  if (!original) {
    throw Error("BAA fehlt");
  }
  const changeInstance = (instance: number) =>
    h.database.admin.query(
      "update sps_controller set device_instance=$1, version=version+1 where tenant_id=$2 and id=$3",
      [instance, h.tenant, controllerId],
    );
  await changeInstance(original.deviceInstance + 1);
  expect((await send(3, resume).expect(409)).body).toMatchObject({ code: "TARGET_CHANGED" });
  await changeInstance(original.deviceInstance);
  await send(3, resume).expect(201);
  const admin = h.database.admin;
  const log = await current();
  expect(log.body).toMatchObject({
    editable: true,
    entries: expect.arrayContaining([
      expect.objectContaining({ code: "TEST", version: 2, action: conflict }),
      expect.objectContaining({ code: "TEST", version: 3, action: clarify }),
      expect.objectContaining({ code: "TEST", version: 4, action: resume }),
    ]),
  });
  expect(
    (await admin.query("select control_cabinet_id from plant where id=$1", [plantId])).rows,
  ).toEqual([{ control_cabinet_id: cabinet }]);
  expect(
    (
      await asTenant(h.database, h.database.tenantB, (client) =>
        client.query("select * from pilot_entry"),
      )
    ).rows,
  ).toHaveLength(0);
  for (const sql of ["update pilot_entry set version=8", "delete from pilot_entry"]) {
    await expect(
      asTenant(h.database, h.tenant, (client) => client.query(sql)),
    ).rejects.toMatchObject({ code: "42501" });
  }
  const events = await admin.query("select * from domain_event where entity='pilot_entry'");
  expect(events.rows).toHaveLength(5);
  for (const event of events.rows) {
    expect(event).toMatchObject({
      visibility: "owner",
      visibility_id: null,
      project_id: projectId,
    });
  }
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
  const doc = z
    .object({
      pilotEntries: z.array(
        z.object({ code: z.string(), version: z.number(), projectId: z.string() }),
      ),
    })
    .parse(JSON.parse(text));
  expect(doc.pilotEntries.map((item) => item.code + "/" + item.version).sort()).toEqual([
    "PILOT/1",
    "TEST/1",
    "TEST/2",
    "TEST/3",
    "TEST/4",
  ]);
  expect(doc.pilotEntries.every((item) => item.projectId === projectId)).toBe(true);
  expect(JSON.stringify(events.rows)).not.toContain("Probe/Konflikt");
  expect(
    (await admin.query("select * from audit_log where entity='pilot_entry'")).rows,
  ).toHaveLength(5);
  await admin.query("update project set status='closed',closed_at=now() where id=$1", [projectId]);
  expect((await current()).body).toMatchObject({ editable: false });
  await send(4, conflict).expect(409);
}, 60_000);
