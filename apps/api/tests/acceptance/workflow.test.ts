import type TestAgent from "supertest/lib/agent.js";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { acceptanceView } from "../../src/acceptance/acceptance.schemas.ts";
import { deviceDetailSchema } from "../../src/devices/field-device.schemas.ts";
import { handoverMeta, handoverView } from "../../src/handovers/handovers.schemas.ts";
import { inspectionView } from "../../src/inspections/inspections.schemas.ts";
import { reviewStateSchema } from "../../src/review/review.schemas.ts";
import type { ActionBody } from "../../src/review/review.schemas.ts";
import {
  detailSchema,
  portfolioSchema,
  savedSchema,
} from "../../src/schematics/schematic.schemas.ts";
import type { RevisionInput } from "../../src/schematics/schematic.schemas.ts";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness, JsonBody } from "../support/harness.ts";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});

type Project = Awaited<ReturnType<typeof engineeringProject>>;

async function twoPlans(p: Project, planner: TestAgent) {
  const root = "/projects/" + p.projectId + "/schematics";
  async function plan(number: string, index: string, parent?: RevisionInput["parent"]) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([400, 200]);
    const x = index === "B" ? 240 : 100;
    page.drawText(number + " / " + index, { x: 15, y: 170 });
    page.drawCircle({ x, y: 100, size: 16, borderWidth: 1 });
    page.drawText("M", { x: x - 8, y: 94 });
    page.drawText("BMK: V14", { x: x + 20, y: 110 });
    const point = { x: x / 400, y: 0.5 };
    const drawing = {
      pages: [{ capacity: 300, note: "" }],
      rooms: [],
      zones: [],
      positions: [
        {
          id: "motor",
          page: 1,
          ...point,
          source: { ...point, symbol: "M" },
          label: "Ventilantrieb",
          zoneId: null,
          bmk: "V14",
          signal: "",
          communication: "",
          note: "",
          estimate: { DO: null, AO: 2, DI: null, AI: null },
        },
      ],
    };
    const result = await h
      .call(planner, "post", root)
      .field("drawing", JSON.stringify(drawing))
      .field(
        "revision",
        JSON.stringify({ index, number, title: "Raum 1-146", trade: "Lüftung", parent }),
      )
      .attach("file", Buffer.from(await pdf.save()), number + ".pdf")
      .expect(201);
    return savedSchema.parse(result.body);
  }
  async function link(number: string) {
    const first = await plan(number, "A");
    const result = await h
      .call(planner, "post", root + "/" + first.id + "/confirm", {
        kind: "link",
        version: first.version,
        positionId: "motor",
        deviceId: p.device.id,
        deviceVersion: p.device.version,
        plantId: p.plantId,
        controllerId: p.controllerId,
      })
      .expect(201);
    return savedSchema.parse(result.body);
  }
  const previous = await link("830.01");
  const parallel = await link("830.02");
  const next = await plan("830.01", "B", previous);
  const confirm = {
    version: next.version,
    previous,
    choices: [],
    decisions: [
      {
        previousId: "motor",
        targetId: "motor",
        action: "match",
        corrections: true,
        link: true,
        deviceVersion: p.device.version,
      },
    ],
  };
  await h.call(planner, "post", root + "/" + next.id + "/activate", confirm).expect(200);
  const overview = async () =>
    portfolioSchema.parse((await h.call(planner, "get", root + "/overview").expect(200)).body);
  expect(await overview()).toMatchObject({
    plans: 2,
    devices: 1,
    positions: 2,
    objects: 1,
    confirmed: { DO: 0, AO: 1, DI: 0, AI: 0 },
    occurrences: expect.arrayContaining([
      expect.objectContaining({ planId: parallel.id }),
      expect.objectContaining({ planId: next.id }),
    ]),
  });
  const archive = async () =>
    detailSchema.parse((await h.call(planner, "get", root + "/" + previous.id).expect(200)).body);
  expect(await archive()).toMatchObject({
    revision: { status: "archived" },
    canEdit: false,
    links: [{ device: { id: p.device.id, version: p.device.version, roomNumber: "1-146" } }],
  });
  return { archive, overview };
}

async function releaseAndInstall(p: Project, planner: TestAgent, contractor: TestAgent) {
  const {
    controllerPath: root,
    owner: { agent: owner },
  } = p;
  const review = async () =>
    reviewStateSchema.parse((await h.call(owner, "get", root + "/review").expect(200)).body);
  const act = async (
    who: TestAgent,
    action: ActionBody["action"],
    extra: Pick<ActionBody, "revisionName" | "acceptanceToken"> = {},
  ) => {
    const { controller } = await review();
    return h.call(who, "post", root + "/actions", {
      action,
      version: controller.version,
      ...extra,
    });
  };
  expect((await act(planner, "submit-phase-3")).status).toBe(200);
  expect((await act(planner, "release-phase-3")).status).toBe(403);
  expect((await act(owner, "release-phase-3", { revisionName: "Planung A" })).status).toBe(200);
  expect((await act(owner, "start-execution")).status).toBe(200);
  const incomplete = await act(contractor, "submit-phase-5");
  expect(incomplete.status).toBe(422);
  expect(JSON.stringify(incomplete.body)).toContain("PR-17");

  const { controller } = await review();
  await h
    .call(owner, "patch", root, {
      version: controller.version,
      description: "Ventilantrieb",
      location: "1-125",
      ipAddress: "192.0.2.30",
      subnetMask: "255.255.255.0",
      gateway: "192.0.2.1",
      vlan: "710",
      deviceInstance: 1_501_228,
    })
    .expect(200);
  const path = "/field-devices/" + p.device.id;
  const { device } = deviceDetailSchema.parse(
    (await h.call(contractor, "get", path).expect(200)).body,
  );
  const execution = {
    version: device.version,
    position: device.position,
    roomNumber: device.roomNumber,
    responsibility: device.responsibility,
    textIndividual: device.textIndividual,
    bmk: "V14",
    enabledOptionals: [],
    placeholderValues: {},
    specification: { supplier: "Testlieferant", make: "Prüfmuster", model: "MV-30" },
    objectValues: {},
    customObjects: [],
  };
  await h
    .call(contractor, "put", path, { ...execution, textIndividual: "Unerlaubter Planungstext" })
    .expect(403);
  // PR-20 · Die Verschiebung von AO nach DI bleibt geschützt, trotz gleicher Gesamtzahl.
  await h
    .call(contractor, "put", path, {
      ...execution,
      objectValues: { AO01: { hwPoints: { DO: 0, AO: 0, DI: 1, AI: 0 } } },
    })
    .expect(403);
  await h.call(contractor, "put", path, execution).expect(200);
  return act;
}

test("T-30 · FA-812, FA-814, FA-818, FA-821, FA-822 · zwei Pläne für ein Feldgerät bis zur technischen Nachprüfung", async () => {
  const p = await engineeringProject(h);
  const {
    owner: { agent: owner },
    projectId,
    controllerPath: root,
  } = p;
  const { agent: planner } = await p.member("planung", "planner", "edit");
  const { agent: contractor } = await p.member("montage", "contractor", "edit");
  const { agent: reader } = await p.member("lesen", "planner", "read-only");
  const { archive, overview } = await twoPlans(p, planner);
  const act = await releaseAndInstall(p, planner, contractor);
  const path = root + "/handovers";
  const delivery = async () =>
    handoverView.parse((await h.call(owner, "get", path + "?file=true").expect(200)).body);
  const saveHandover = async (
    name: string,
    { version, fingerprint }: Awaited<ReturnType<typeof delivery>>,
  ) => {
    const result = await h
      .call(contractor, "post", path, { version, fingerprint, projectId, name })
      .expect(201);
    return handoverMeta.parse(result.body);
  };
  const planning = await delivery();
  const { history, sheets } = planning;
  expect(history).toMatchObject([{ name: "Planung A", revisionNumber: 0 }]);
  expect(sheets.find((s) => s.name === "I-O")?.rows).toHaveLength(1);
  expect(sheets.find((s) => s.name === "Feldgeräte")?.rows).toHaveLength(1);
  const source = await saveHandover("Montage B", planning);
  const checks = root + "/inspections/" + source.id;
  await h.call(reader, "get", checks).expect(403);
  const list = inspectionView.parse((await h.call(contractor, "get", checks).expect(200)).body);
  const connection = list.rows.find((r) => r.kind === "connection");
  if (!connection) {
    throw new Error("Anschluss AO01 fehlt");
  }
  expect(connection.label).toContain("AO");
  const failure = {
    key: connection.key,
    previous: 0,
    outcome: "failed",
    jpeg: null,
    note: "Antrieb ohne Hub",
  };
  const parallel = await Promise.all(
    [contractor, owner].map((who) => h.call(who, "post", checks, { changes: [failure] })),
  );
  expect(parallel.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  const pathToApproval = root + "/acceptance";
  const view = async () =>
    acceptanceView.parse((await h.call(owner, "get", pathToApproval).expect(200)).body);
  const decide = async (decision: JsonBody) => {
    const { token } = await view();
    await h.call(owner, "post", pathToApproval, { token, ...decision }).expect(201);
  };
  const approve = (sourceId: string, reference: string) =>
    decide({
      action: "approve",
      sourceId,
      reference,
      kinds: ["connection"],
      allowMajor: false,
    });
  await approve(source.id, "Prüfplan B");
  const id = (await view()).items[0]?.item.id;
  if (!id) {
    throw new Error("Mangel am Anschluss fehlt");
  }
  await decide({
    action: "assess",
    id,
    severity: "critical",
    responsibleId: null,
    due: null,
    note: "Keine Funktion",
  });
  expect((await act(contractor, "submit-phase-5")).status).toBe(200);
  const accept = (revisionName: string, acceptanceToken: string) =>
    act(owner, "accept", { revisionName, acceptanceToken });
  const before = await view();
  expect((await accept("Abnahme B", before.token)).status).toBe(422);
  await h
    .call(owner, "post", checks, {
      changes: [{ ...failure, previous: 1, outcome: "passed", note: "Hub kontrolliert" }],
    })
    .expect(201);
  expect((await accept("Abnahme B", before.token)).status).toBe(409);
  expect((await accept("Abnahme B", (await view()).token)).status).toBe(422);
  await decide({ action: "resolve", id, note: "Vollständiger Hub vor Ort bestätigt" });
  expect((await accept("Abnahme B", (await view()).token)).status).toBe(200);
  const accepted = await view();
  expect(accepted).toMatchObject({
    accepted: true,
    open: 0,
    receipts: [{ name: "Abnahme B", criteria: { sourceId: source.id } }],
  });
  expect((await delivery()).history.map((x) => x.name)).toEqual([
    "Abnahme B",
    "Montage B",
    "Planung A",
  ]);
  expect(await overview()).toMatchObject({ devices: 1, positions: 2, confirmed: { AO: 1 } });
  expect(await archive()).toMatchObject({
    links: [{ device: { version: p.device.version } }],
    currentLinks: [{ device: { version: p.device.version + 1, bmk: "V14" } }],
  });
  // Die frühere Software erlaubte eine Freigabe bei bereits abgenommener SPS.
  // Solche Altzeilen bleiben in der Historie, ohne die Folgerevision freizugeben.
  const legacy = {
    kind: "criteria",
    criteria: {
      sourceId: source.id,
      reference: "Nachführung vor #281",
      kinds: ["connection"],
      allowMajor: true,
    },
  };
  const inserted = await h.database.admin.query(
    `insert into acceptance_entry
      (tenant_id, controller_id, handover_id, created_by, author, version, record)
     select tenant_id, controller_id, handover_id, created_by, author, version + 1, $3::jsonb
     from acceptance_entry
     where tenant_id = $1 and controller_id = $2 and revision_number is not null`,
    [h.tenant, p.controllerId, JSON.stringify(legacy)],
  );
  expect(inserted.rowCount).toBe(1);
  expect((await view()).criteria).toEqual(accepted.criteria);
  // FA-822 · Ein früherer Abnahmenachweis ist keine Freigabe der nächsten Ausführung.
  expect((await act(owner, "reopen-to-execution")).status).toBe(200);
  const revised = await saveHandover("Montage C", await delivery());
  expect((await act(contractor, "submit-phase-5")).status).toBe(200);
  const again = await view();
  const blocked = await accept("Abnahme C", again.token);
  expect(blocked.status).toBe(422);
  expect(blocked.body).toMatchObject({ code: "ACCEPTANCE_BLOCKED" });
  expect(again.criteria).toBeNull();
  expect(again.releases.at(-1)?.criteria).toEqual(legacy.criteria);
  expect(again.receipts).toEqual(accepted.receipts);
  await approve(revised.id, "Prüfplan C");
  const untested = await view();
  expect(untested.blocked).toBeGreaterThan(0);
  const revisedChecks = root + "/inspections/" + revised.id;
  await h
    .call(owner, "post", revisedChecks, {
      changes: [{ ...failure, outcome: "passed", note: "Anschluss erneut geprüft" }],
    })
    .expect(201);
  const tested = await view();
  expect(tested.blocked).toBe(0);
  expect((await accept("Abnahme C", tested.token)).status).toBe(200);
  const final = await view();
  expect(final.receipts).toHaveLength(2);
  expect(final.receipts[0]).toEqual(accepted.receipts[0]);
  expect(final.receipts[1]).toMatchObject({
    name: "Abnahme C",
    criteria: { sourceId: revised.id, reference: "Prüfplan C" },
  });
  await h
    .call(owner, "post", pathToApproval, {
      action: "approve",
      token: final.token,
      sourceId: source.id,
      reference: "Nachträgliche Freigabe",
      kinds: ["connection"],
      allowMajor: true,
    })
    .expect(403);
  expect((await view()).criteria).toEqual(final.criteria);
}, 60_000);
