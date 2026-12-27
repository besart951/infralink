import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { acceptanceView } from "../../src/acceptance/acceptance.schemas.ts";
import { connect, eventFor, isReady } from "../support/live-client.ts";
import { insertId } from "../db/database.fixture.ts";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { handoverMeta, handoverView } from "../../src/handovers/handovers.schemas.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});

test("FA-822 · T-29 · Übergabe, Projektkonten, Nachprüfung und Statuswechsel in einer SPS", async () => {
  const {
    owner: { agent: owner },
    projectId,
    member,
    controllerPath,
    controllerId,
    cabinet,
    device,
  } = await engineeringProject(h);
  const { agent: planner } = await member("plan", "planner", "edit");
  const { agent: reader } = await member("leser", "planner", "read-only");
  const { agent: foreign } = await member("fremd", "contractor");
  const path = controllerPath + "/acceptance";
  await h.call(reader, "get", path).expect(403);
  await h.call(foreign, "get", path).expect(404);
  expect((await h.call(owner, "get", path).expect(200)).body).toMatchObject({
    required: false,
    items: [],
  });
  const delivery = controllerPath + "/handovers";
  const { version, fingerprint } = handoverView.parse((await h.call(owner, "get", delivery)).body);
  const source = handoverMeta.parse(
    (
      await h
        .call(planner, "post", delivery, { version, fingerprint, projectId, name: "Prüfbasis A" })
        .expect(201)
    ).body,
  );
  const inspect = controllerPath + "/inspections/" + source.id;
  const change = {
    key: "device/" + device.id,
    outcome: "failed",
    previous: 0,
    note: "Haltebügel fehlt",
    jpeg: null,
  };
  await h.call(planner, "post", inspect, { changes: [change] }).expect(201);
  expect((await h.call(owner, "get", path).expect(200)).body).toMatchObject({
    required: true,
    owner: true,
    items: [{ item: { stage: "reported", sourceId: source.id } }],
  });
  const view = async () =>
    acceptanceView.parse((await h.call(owner, "get", path).expect(200)).body);
  const { token, items } = await view();
  const id = items[0]?.item.id ?? "";
  const approve = {
    token,
    action: "approve",
    sourceId: source.id,
    kinds: ["device"],
    reference: "Prüfplan A",
    allowMajor: true,
  };
  await h.call(planner, "post", path, approve).expect(403);
  await h.call(owner, "post", path, { ...approve, kinds: ["function"] }).expect(422);
  await h.call(owner, "post", path, { ...approve, sourceId: controllerId }).expect(404);
  const pair = await Promise.all([
    h.call(owner, "post", path, approve),
    h.call(owner, "post", path, approve),
  ]);
  expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const assess = {
    action: "assess",
    id,
    severity: "critical",
    responsibleId: null,
    due: null,
    note: "Befestigung unsicher",
    token: (await view()).token,
  };
  await h.call(owner, "post", path, assess).expect(201);
  const { rows } = await h.database.admin.query<{ version: number }>(
    "update sps_controller set status='review-phase-5' where id=$1 returning version",
    [controllerId],
  );
  const act = {
    action: "accept",
    version: rows[0]?.version ?? 0,
    revisionName: "Abnahme mit Restarbeiten",
  };
  const actionPath = controllerPath + "/actions";
  await h.call(planner, "post", actionPath, act).expect(403);
  const blocked = await h.call(owner, "post", actionPath, act).expect(422);
  expect(blocked.body).toMatchObject({ code: "ACCEPTANCE_BLOCKED" });
  expect((await view()).blocked).toBe(1);
  const critical = await view();
  expect(critical.items[0]?.hold).toMatch(/Kritisch/);
  const submit = async (action: string, note: string) => ({
    token: (await view()).token,
    id,
    action,
    note,
  });
  await h.call(owner, "post", path, await submit("resolve", "Noch nicht geprüft")).expect(422);
  await h.call(owner, "post", path, await submit("waive", "Trotz Defekt")).expect(422);
  await h
    .call(owner, "post", path, { ...assess, severity: "minor", token: critical.token })
    .expect(422);
  const passed = { ...change, outcome: "passed", note: "Halterung verschraubt", previous: 1 };
  await h.call(owner, "post", inspect, { changes: [passed] }).expect(201);
  await h.call(owner, "post", actionPath, { ...act, acceptanceToken: critical.token }).expect(409);
  await h.call(owner, "post", actionPath, act).expect(422);
  await h
    .call(owner, "post", path, await submit("resolve", "Befund vor Ort bestätigt"))
    .expect(201);
  const current = await view();
  expect(current).toMatchObject({ blocked: 0, open: 0 });
  await h.call(owner, "post", actionPath, act).expect(409);
  const adminId = await h.member("owner", "admin@engineering.example");
  await h.database.admin.query(
    "update tenant_member set is_admin=true where tenant_id=$1 and user_id=$2",
    [h.tenant, adminId],
  );
  const admin = await h.signIn("admin@engineering.example");
  const { agent: installer, id: installerId } = await member("monteur", "contractor", "edit");
  await h.call(owner, "post", actionPath, { ...act, acceptanceToken: current.token }).expect(409);
  const manual = {
    action: "report",
    sourceId: source.id,
    title: "Beschriftung X7.2",
    note: "Schild fehlt",
    token: (await view()).token,
  };
  await h.call(owner, "post", path, manual).expect(201);
  const open = await view();
  const second = open.items.find((line) => line.item.title === manual.title)?.item.id ?? "";
  const major = {
    ...assess,
    id: second,
    severity: "major",
    note: "Kennzeichnung unvollständig",
    responsibleId: installerId,
    due: "2027-03-31",
    token: open.token,
  };
  await h.call(owner, "post", path, { ...major, responsibleId: controllerId }).expect(422);
  await h.call(owner, "post", path, major).expect(201);
  const waiver = {
    ...(await submit("waive", "Beschriftung vor Ort lesbar, dauerhaftes Schild folgt")),
    id: second,
  };
  await h.call(owner, "post", path, { ...waiver, note: " " }).expect(400);
  await h.call(owner, "post", path, waiver).expect(201);
  const before = await view();
  expect(before.blocked).toBe(0);
  const permission = "/projects/" + projectId + "/members/" + installerId;
  const live = await connect(h, "bau@engineering.example");
  try {
    await live.waitFor(isReady);
    await h.call(admin, "put", permission, { access: "read-only" }).expect(204);
    await live.waitFor((m) => m.type === "reset", 2800);
    expect(live.messages.some(eventFor("project_member"))).toBe(false);
  } finally {
    await live.close();
  }
  expect((await view()).blocked).toBe(1);
  await h.call(owner, "post", actionPath, { ...act, acceptanceToken: before.token }).expect(409);
  await h.call(installer, "get", path).expect(403);
  await h.call(admin, "put", permission, { access: "edit" }).expect(204);
  const now = await view();
  const accepted = await h
    .call(owner, "post", actionPath, { ...act, acceptanceToken: now.token })
    .expect(200);
  expect(accepted.body).toMatchObject({ status: "accepted", revision: { name: act.revisionName } });
  const atAcceptance = await view();
  expect(atAcceptance.accepted).toBe(true);
  expect(atAcceptance.receipts).toHaveLength(1);
  expect(atAcceptance.receipts[0]).toMatchObject({
    name: act.revisionName,
    criteria: { reference: approve.reference },
    rounds: [{ sourceId: source.id, version: 2 }],
  });
  const erased = await h
    .call(owner, "post", path, {
      ...major,
      token: atAcceptance.token,
      responsibleId: null,
      due: null,
    })
    .expect(422);
  expect(erased.body).toMatchObject({ code: "TRACKING" });
  const installerView = acceptanceView.parse((await h.call(installer, "get", path)).body);
  expect(installerView.team).toEqual([]);
  const repair = {
    action: "ready",
    id: second,
    token: installerView.token,
    note: "Schild montiert",
  };
  await h.call(installer, "post", path, { ...repair, action: "resolve" }).expect(403);
  await h.call(installer, "post", path, repair).expect(201);
  await h
    .call(owner, "post", path, { ...(await submit("resolve", "Schild geprüft")), id: second })
    .expect(201);
  const after = await view();
  expect(after.open).toBe(0);
  expect(after.receipts).toEqual(atAcceptance.receipts);
  expect(after.items.find((line) => line.item.id === second)?.trail.map((d) => d.action)).toEqual([
    "report",
    "assess",
    "waive",
    "ready",
    "resolve",
  ]);
  for (const table of ["audit_log", "domain_event"]) {
    const events = await h.database.admin.query(
      "select entity_id from " + table + " where entity='acceptance_entry'",
    );
    expect(events.rows).toHaveLength(9);
  }
  // Nach dem Projektwechsel sieht das nächste Montageteam keine früheren Befunde.
  const problem = {
    ...change,
    previous: 2,
    outcome: "blocked",
    note: "Befestigung erneut kontrollieren",
  };
  await h.call(owner, "post", inspect, { changes: [problem] }).expect(201);
  const again = await view();
  expect(again.blocked).toBe(1);
  expect(again.receipts).toEqual(atAcceptance.receipts);
  await h.database.admin.query("update project set status='closed', closed_at=now() where id=$1", [
    projectId,
  ]);
  const newProject = await insertId(
    h.database.admin,
    "insert into project(tenant_id,name,start_date,end_date) values ($1,'Umbau','2027-01-01','2027-12-31')",
    [h.tenant],
  );
  await h.database.admin.query(
    "insert into project_control_cabinet(tenant_id,project_id,control_cabinet_id) values ($1,$2,$3)",
    [h.tenant, newProject, cabinet],
  );
  await h
    .call(admin, "put", "/projects/" + newProject + "/members/" + installerId, { access: "edit" })
    .expect(204);
  expect(
    acceptanceView.parse((await h.call(installer, "get", path).expect(200)).body),
  ).toMatchObject({ sources: [], items: [], releases: [], receipts: [], projectId: newProject });
  await h.call(planner, "get", path).expect(404);
  await h.call(installer, "get", path + "?sourceId=" + source.id).expect(404);
  const old = await view();
  expect(old.projectId).toBe(newProject);
  expect(old.blocked).toBe(2);
  expect(old.items.find((l) => l.item.id === id)).toMatchObject({
    archived: true,
    item: { stage: "reported", severity: "critical" },
  });
  await h.call(owner, "post", path, { ...assess, token: again.token }).expect(409);
  await h.call(owner, "post", path, { ...assess, token: old.token }).expect(201);
  await h
    .call(
      owner,
      "post",
      path,
      await submit("resolve", "Nachprüfung der Bauherrschaft vor Ort am Haltebügel"),
    )
    .expect(201);
  expect((await view()).blocked).toBe(1);
}, 60_000);
