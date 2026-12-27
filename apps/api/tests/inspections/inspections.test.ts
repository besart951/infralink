import { connect, eventFor, isReady } from "../support/live-client.ts";
import sharp from "sharp";
import { inspectionView, proof } from "../../src/inspections/inspections.schemas.ts";
import { afterAll, beforeAll, test, expect } from "vite-plus/test";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { handoverView, handoverMeta } from "../../src/handovers/handovers.schemas.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
test("FA-821 · T-28 · Nur berechtigte Prüfende der SPS dürfen auf einen gespeicherten Übergabestand zugreifen", async () => {
  const {
    owner: { agent: owner },
    projectId,
    member,
    controllerPath,
    controllerId,
    device,
  } = await engineeringProject(h);
  const { agent: planner, id: plannerId } = await member("plan", "planner", "edit");
  const { agent: reader } = await member("leser", "planner", "read-only");
  const { agent: other } = await member("fremd", "contractor");
  const delivery = controllerPath + "/handovers";
  const path = controllerPath + "/inspections";
  const snapshot = async (name: string) => {
    const { version, fingerprint } = handoverView.parse(
      (await h.call(owner, "get", delivery).expect(200)).body,
    );
    return handoverMeta.parse(
      (await h.call(owner, "post", delivery, { projectId, version, fingerprint, name }).expect(201))
        .body,
    );
  };
  const base = await snapshot("Vor der Montage");
  const target = path + "/" + base.id;
  const key = "device/" + device.id;
  await h.call(planner, "get", path).expect(200);
  await h.call(reader, "get", path).expect(403);
  await h.call(other, "get", target).expect(404);
  await h.call(planner, "get", path + "/" + controllerId).expect(404);
  await h.call(reader, "get", target + "?file=true").expect(403);
  const initial = await h.call(planner, "get", target).expect(200);
  expect(initial.body).toMatchObject({
    version: 0,
    editable: true,
    rows: expect.arrayContaining([expect.objectContaining({ key, latest: null })]),
  });

  const state = async (params = "") =>
    inspectionView.parse((await h.call(owner, "get", target + params).expect(200)).body);
  const after = path + "/" + (await snapshot("Nach der Montage")).id;
  const { agent: contractor } = await member("unternehmer", "contractor", "edit");
  const jpeg = (
    await sharp({ create: { width: 16, height: 24, channels: 3, background: "red" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer()
  ).toString("base64");
  const change = { key, previous: 0, outcome: "failed", note: "Haltebügel fehlt", jpeg };
  const body = { changes: [change] };
  await h.call(contractor, "post", target, body).expect(403);
  await h.call(reader, "post", target, body).expect(403);
  await h.call(other, "post", target, body).expect(404);
  await h
    .call(owner, "post", target, { changes: [{ ...change, key: "device/" + controllerId }] })
    .expect(400);
  await h.call(owner, "post", target, { changes: [{ ...change, by: controllerId }] }).expect(400);
  await h.call(owner, "post", target, { changes: [{ ...change, note: "  " }] }).expect(400);
  await h.call(owner, "post", target, { changes: [change, change] }).expect(400);
  await h
    .call(owner, "post", target, { changes: [{ ...change, jpeg: "/9j/AAAAAAAA" }] })
    .expect(400);
  await h.call(owner, "get", target + "?version=1").expect(404);
  await h.call(owner, "get", target + "?kind=automatic").expect(400);
  const live = await connect(h, "leser@engineering.example");
  const tester = await connect(h, "unternehmer@engineering.example");
  try {
    const cursor = (await live.waitFor(isReady)).cursor;
    await tester.waitFor(isReady);
    const pair = await Promise.all([
      h.call(planner, "post", target, body),
      h.call(planner, "post", target, body),
    ]);
    expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    await tester.waitFor(eventFor("inspection_round"), 4000);
    await h
      .call(owner, "post", controllerPath + "/comments", { text: "Sichtbare Markierung" })
      .expect(201);
    await live.waitFor(eventFor("comment"), 4000);
    expect(live.messages.some(eventFor("inspection_round"))).toBe(false);
    const replay = await connect(h, "leser@engineering.example");
    try {
      await replay.waitFor(isReady);
      replay.send({ type: "resume", after: cursor });
      await replay.waitFor(eventFor("comment"), 4000);
      expect(replay.messages.some(eventFor("inspection_round"))).toBe(false);
    } finally {
      await replay.close();
    }
  } finally {
    await Promise.all([live.close(), tester.close()]);
  }
  const first = await state("?file=true&version=1");
  const original = first.entries[0];
  expect(original).toMatchObject({
    key,
    outcome: "failed",
    note: change.note,
    version: 1,
    author: "plan@engineering.example",
    by: plannerId,
  });
  if (!original?.photoId) {
    throw Error("Fotobeleg fehlt");
  }
  const pathPhoto = "/photos/" + original.photoId;
  const image = await h.call(contractor, "get", target + pathPhoto).expect(200);
  const { jpeg: clean } = proof.parse(image.body);
  const details = await sharp(Buffer.from(clean, "base64")).metadata();
  expect(details).toMatchObject({ width: 24, height: 16, format: "jpeg" });
  expect(details.exif).toBeUndefined();
  expect(image.headers["cache-control"]).toContain("no-store");
  await h.call(owner, "get", after + pathPhoto).expect(404);
  await h.call(other, "get", target + pathPhoto).expect(404);
  await h.call(reader, "get", target + pathPhoto).expect(403);
  const second = inspectionView.parse((await h.call(owner, "get", after).expect(200)).body);
  expect(second.version).toBe(0);
  expect(second.entries).toEqual([]);
  const point = first.rows.find((r) => r.kind === "point");
  if (!point) {
    throw Error("BACnet fehlt");
  }
  const ok = { previous: 0, key: point.key, outcome: "passed", note: "", jpeg: null };
  await h.call(owner, "post", target, { changes: [ok, change] }).expect(409);
  expect((await state()).version).toBe(1);
  await h.call(owner, "post", target, { changes: [ok] }).expect(201);
  await h
    .call(owner, "post", target, { changes: [{ ...ok, key, previous: 1, note: "Bügel montiert" }] })
    .expect(201);
  expect(
    (await state("?q=unauffindbar&watch=" + encodeURIComponent(key))).entries.map((r) => r.outcome),
  ).toEqual(["failed", "passed"]);
  expect((await state("?kind=device")).rows[0]).toMatchObject({
    key,
    latest: { outcome: "passed", version: 3 },
  });
  expect((await state("?state=failed")).total).toBe(0);
  await h.database.admin.query("update tenant_member set display_name='Nachher' where user_id=$1", [
    plannerId,
  ]);
  expect(await state("?file=true&version=1")).toEqual(first);
  const events = await h.database.admin.query(
    "select * from domain_event where entity='inspection_round'",
  );
  expect(events.rowCount).toBe(3);
  expect(JSON.stringify(events.rows)).not.toContain(change.note);
  const audit = await h.database.admin.query(
    "select * from audit_log where entity='inspection_round'",
  );
  expect(audit.rowCount).toBe(3);
  expect(JSON.stringify(audit.rows)).not.toContain(clean);
  const db = await h.database.app.pool.connect();
  try {
    await db.query("begin");
    await db.query("select set_config('app.tenant_id',$1,true)", [h.database.tenantB]);
    expect((await db.query("select id from inspection_round")).rowCount).toBe(0);
    expect((await db.query("select id from inspection_photo")).rowCount).toBe(0);
  } finally {
    await db.query("rollback");
    db.release();
  }
  await h.database.admin.query("update sps_controller set status='execution-phase-5' where id=$1", [
    controllerId,
  ]);
  await h.call(planner, "post", after, body).expect(403);
  await h.call(contractor, "post", after, body).expect(201);
  expect(await state("?file=true&version=1")).toEqual(first);
  await h.database.admin.query("delete from project_member where user_id=$1", [plannerId]);
  await h.call(planner, "get", target + pathPhoto).expect(404);
  await h.call(planner, "get", target + "?file=true").expect(404);
});
