import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { handoverView, archiveSchema } from "../../src/handovers/handovers.schemas.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
test("FA-818 T-25 · Vorschau, Berechtigungen, Arbeits- und SPS-Revision sichern und getrennt wieder öffnen", async () => {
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
  const path = controllerPath + "/handovers";
  const history = path + "/" + projectId + "/";
  const view = async () =>
    handoverView.parse((await h.call(editor, "get", path + "?file=true").expect(200)).body);
  await h.call(other, "get", path).expect(404);
  const position = {
    id: "pos1",
    page: 1,
    x: 0.1,
    y: 0.2,
    source: null,
    label: "Ventil",
    bmk: "T1",
    signal: "0–10 V",
    communication: "Draht",
    note: "Kontakt vor Ort klären",
    zoneId: null,
    estimate: { DO: null, DI: null, AI: null, AO: 99 },
  };
  const drawing = {
    pages: [{ capacity: null, note: "" }],
    zones: [],
    rooms: [],
    positions: [position, { ...position, id: "pos2", note: "Kein Bezug zur SPS" }],
  };
  const links = [
    {
      positionId: "pos1",
      deviceId: device.id,
      kind: "link",
      userId: crypto.randomUUID(),
      confirmedAt: new Date().toISOString(),
    },
  ];
  await h.database.admin.query(
    "insert into project_schematic(tenant_id,project_id,file_name,original,drawing,links) values ($1,$2,'Test.pdf',$3,$4,$5)",
    [h.tenant, projectId, Buffer.from("%PDF-1.7"), JSON.stringify(drawing), JSON.stringify(links)],
  );
  const initial = await view();
  const cases = initial.sheets
    .find((s) => s.name === "Offene Punkte")
    ?.rows.flatMap((r) => r.values);
  expect(cases).toContain(position.note);
  expect(cases).not.toContain("Kein Bezug zur SPS");
  expect(initial.sheets.find((s) => s.name === "Signale")?.rows[0]?.values).toContain(
    position.signal,
  );
  expect(initial.sheets.find((s) => s.name === "I-O")?.rows.flatMap((r) => r.values)).not.toContain(
    99,
  );
  expect(initial).toMatchObject({
    canSave: true,
    history: [],
    version: 0,
    project: { id: projectId, name: "Lüftung" },
  });
  expect(initial.sheets.find((x) => x.name === "Feldgeräte")?.rows).toHaveLength(1);
  const objects = initial.sheets.find((x) => x.name === "BACnet")?.rows;
  expect(objects?.some((x) => x.values.includes("B015_228_2111_BAA_R03Vtl14_AO01"))).toBe(true);
  const input = { projectId, version: 0, fingerprint: initial.fingerprint, name: "Installation" };
  await h.call(reader, "post", path, input).expect(403);
  await h.call(owner, "post", path, { ...input, name: " " }).expect(400);
  await h.call(owner, "post", path, { ...input, projectId: controllerId }).expect(409);
  await h.call(owner, "post", path, { ...input, sheets: [] }).expect(400);
  const pair = await Promise.all([
    h.call(owner, "post", path, input),
    h.call(editor, "post", path, input),
  ]);
  expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const first = archiveSchema.parse((await h.call(editor, "get", history + "1").expect(200)).body);
  expect(first).toMatchObject({
    version: 1,
    name: input.name,
    sheets: initial.sheets.map(({ name, columns, rows }) => ({ name, columns, rows })),
    revisionNumber: null,
  });
  await h.call(editor, "get", path + "/" + controllerId + "/1").expect(404);
  await h.call(reader, "get", history + "1").expect(403);
  await h.call(other, "get", history + "1").expect(404);
  expect(handoverView.parse((await h.call(reader, "get", path).expect(200)).body)).toMatchObject({
    canSave: false,
    history: [],
  });
  const oldView = await view();
  await h
    .call(editor, "post", controllerPath + "/comments", { text: "Signal abklären" })
    .expect(201);
  await h
    .call(editor, "post", path, { ...input, version: 1, fingerprint: oldView.fingerprint })
    .expect(409);
  const now = await view();
  expect(
    now.sheets
      .find((s) => s.name === "Offene Punkte")
      ?.rows.some((r) => r.values.includes("Signal abklären")),
  ).toBe(true);
  const { rows } = await h.database.admin.query<{ version: number }>(
    "update sps_controller set status='review-phase-3' where id=$1 returning version",
    [controllerId],
  );
  await h
    .call(owner, "post", path, { ...input, version: 1, fingerprint: now.fingerprint })
    .expect(403);
  await h
    .call(owner, "post", controllerPath + "/actions", {
      action: "release-phase-3",
      version: rows[0]?.version ?? 0,
      revisionName: "Revision Lüftung",
    })
    .expect(200);
  const revision = archiveSchema.parse(
    (await h.call(owner, "get", history + "2").expect(200)).body,
  );
  expect(revision).toMatchObject({ name: "Revision Lüftung", revisionNumber: 0, version: 2 });
  expect(
    revision.sheets
      .find((s) => s.name === "Offene Punkte")
      ?.rows.some((r) => r.values.includes("Signal abklären")),
  ).toBe(true);
  expect(archiveSchema.parse((await h.call(owner, "get", history + "1").expect(200)).body)).toEqual(
    first,
  );
  const final = await view();
  expect(final.history.map((s) => s.version)).toEqual([2, 1]);
  expect(final.canSave).toBe(false);
  for (const t of ["domain_event", "audit_log"]) {
    const records = await h.database.admin.query(
      "select entity_id from " + t + " where entity='sps_handover'",
    );
    expect(records.rows).toHaveLength(2);
  }
  const page = handoverView.parse(
    (await h.call(owner, "get", path + "?tab=BACnet&q=AO01").expect(200)).body,
  );
  expect(page.sheets.find((s) => s.name === "Feldgeräte")?.rows).toEqual([]);
  expect(page.sheets.find((s) => s.name === "BACnet")?.rows).toHaveLength(1);
  await h.database.admin.query("update project set status='closed',closed_at=now() where id=$1", [
    projectId,
  ]);
  await h.call(editor, "get", history + "2").expect(404);
  expect(archiveSchema.parse((await h.call(owner, "get", history + "2").expect(200)).body)).toEqual(
    revision,
  );
  const old = handoverView.parse(
    (await h.call(owner, "get", path + "?target=" + revision.id + "&file=true").expect(200)).body,
  );
  expect(old.history).toHaveLength(2);
  expect(old.sheets.find((s) => s.name === "BACnet")?.rows).toEqual(objects);
  const current = await h.database.admin.query<{ version: number }>(
    "update sps_controller set status='review-phase-5' where id=$1 returning version",
    [controllerId],
  );
  await h
    .call(owner, "post", controllerPath + "/actions", {
      action: "accept",
      version: current.rows[0]?.version ?? 0,
      revisionName: "Übernahme ohne Projekt",
    })
    .expect(200);
  const summary = handoverView.parse((await h.call(owner, "get", path).expect(200)).body);
  expect(summary.history).toHaveLength(3);
  expect(summary.history[0]).toMatchObject({
    projectId: null,
    name: "Übernahme ohne Projekt",
    revisionNumber: 1,
  });
  // FA-821 · Bei einer SPS ohne aktuelles Projekt bleibt die globale Revision lesbar.
  const globalProtocol = controllerPath + "/inspections/" + summary.history[0]?.id;
  expect((await h.call(owner, "get", globalProtocol).expect(200)).body).toMatchObject({
    editable: false,
  });
  await h
    .call(owner, "post", globalProtocol, {
      changes: [
        { key: "device/" + device.id, outcome: "passed", note: "", previous: 0, jpeg: null },
      ],
    })
    .expect(403);
});
