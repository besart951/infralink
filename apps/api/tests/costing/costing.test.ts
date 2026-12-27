import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { priceBookSheets } from "@infralink/domain";
import type { PriceBook } from "@infralink/domain";
import writeXlsxFile from "write-excel-file/node";
import { engineeringProject } from "../support/engineering-project.ts";
import { startHarness } from "../support/harness.ts";
import type { Harness } from "../support/harness.ts";
import { connect, eventFor, isReady } from "../support/live-client.ts";
import {
  articleSchema,
  materialsView,
  materialReport,
} from "../../src/materials/materials.schemas.ts";
import { bookView, costingView, costView, offerView } from "../../src/costing/costing.schemas.ts";
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
}, 180_000);
afterAll(async () => {
  await h?.stop();
});
const definition: PriceBook = {
  name: "Einkauf",
  source: "Rahmenvertrag intern",
  validFrom: "2026-01-01",
  validUntil: "2026-12-31",
  prices: [{ reference: "EK-1", unit: "Stk.", cents: 12_000, discount: 1000 }],
  activities: [{ name: "Montage", basis: "device", minutes: 30, hourly: 13_000 }],
};
test("FA-820 · T-27 · Eingekaufte Ansätze bleiben je Firma intern, Freigabe und Nachtrag bleiben prüfbar", async () => {
  const {
    owner: { agent: owner },
    member,
    projectId,
    device,
  } = await engineeringProject(h);
  const { agent: editor } = await member("plan", "planner", "edit");
  const { agent: rival, id: rivalId } = await member("zweite", "planner", "edit");
  const { agent: reader } = await member("leser", "planner", "read-only");
  const { agent: firm } = await member("firma", "contractor", "edit");
  const { agent: other } = await member("fremd", "contractor");
  const prefix = "/projects/" + projectId,
    path = prefix + "/costing",
    prices = path + "/prices",
    offers = path + "/offers",
    materials = prefix + "/materials";

  const view = async (agent: typeof owner) =>
    costingView.parse(
      (
        await h
          .call(agent, "get", path)
          .expect(200)
          .expect("Cache-Control", /no-store/)
      ).body,
    );
  const data = await view(editor);
  if (!data.firm) {
    throw Error("Firma fehlt");
  }
  const firmId = data.firm.id;
  const body = { firmId, definition, confirmed: true, version: 0 };
  expect((await h.call(reader, "get", "/projects").expect(200)).body).toMatchObject([
    { costing: null },
  ]);
  expect((await h.call(editor, "get", "/projects").expect(200)).body).toMatchObject([
    { costing: "firm" },
  ]);
  expect((await h.call(owner, "get", "/projects").expect(200)).body).toMatchObject([
    { costing: "offers" },
  ]);
  await h.call(other, "get", path).expect(404);
  await h.call(reader, "get", path).expect(403);
  await h.call(owner, "post", prices, body).expect(403);
  await h.call(firm, "post", prices, body).expect(403);
  await h.call(editor, "post", prices, { ...body, companyId: crypto.randomUUID() }).expect(400);
  await h.call(editor, "post", prices, { ...body, confirmed: false }).expect(400);

  expect(data).toMatchObject({
    canWrite: true,
    books: [],
    offers: [],
    counts: { device: 1, function: 0 },
  });
  expect(data.counts?.point).toBeGreaterThan(0);
  const bookFile = await writeXlsxFile(
    priceBookSheets(definition).map((s) => ({ sheet: s.name, data: [s.columns, ...s.rows] })),
  ).toBuffer();
  const preview = (agent: typeof owner, buffer: Buffer) =>
    agent
      .post(prices + "/preview")
      .set("X-Tenant-Id", h.tenant)
      .attach("file", buffer, "Preise.xlsx");
  await preview(owner, bookFile).expect(403);
  await preview(editor, Buffer.from("keine Tabelle")).expect(422);
  expect((await preview(editor, bookFile).expect(201)).body).toMatchObject({
    definition,
    version: 0,
    prices: [{ status: "Neu" }],
  });
  expect((await view(editor)).books).toHaveLength(0);
  const article = articleSchema.parse(
    (
      await h
        .call(owner, "post", materials + "/articles", {
          previousId: null,
          confirmed: true,
          definition: {
            manufacturer: "Beispiel",
            model: "Ventil",
            number: "V1",
            unit: "Stk.",
            datasheet: "",
            supplier: "Beispiel",
            priceReference: "EK-1",
            accessories: [],
            alternatives: [],
          },
        })
        .expect(201)
    ).body,
  );
  const source = materialsView
    .parse((await h.call(editor, "get", materials).expect(200)).body)
    .sources.find((s) => s.id === device.id);
  if (!source) {
    throw Error("Feldgerät fehlt");
  }
  const report = materialReport.parse(
    (
      await h
        .call(editor, "put", materials, {
          name: "Lüftung",
          version: 0,
          lines: [
            {
              id: crypto.randomUUID(),
              articleId: article.id,
              choiceId: null,
              quantity: 1000,
              source,
              stage: "confirmed",
              accessories: [],
              note: "",
            },
          ],
        })
        .expect(200)
    ).body,
  );
  const a = await connect(h, "plan@engineering.example"),
    b = await connect(h, "bau@engineering.example"),
    c = await connect(h, "zweite@engineering.example");
  try {
    const cursor = (await a.waitFor(isReady)).cursor;
    const responses = await Promise.all([
      h.call(editor, "post", prices, body),
      h.call(editor, "post", prices, body),
    ]);
    expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const book = bookView.parse(responses.find((r) => r.status === 201)?.body);
    await a.waitFor(eventFor("price_book"), 4000);
    expect(book.definition).toEqual(definition);
    expect((await preview(editor, bookFile).expect(201)).body).toMatchObject({
      definition,
      version: 1,
      prices: [{ status: "Unverändert" }],
    });
    expect((await h.call(editor, "get", prices + "/" + book.id).expect(200)).body).toEqual(book);
    for (const who of [rival, owner]) {
      await h.call(who, "get", prices + "/" + book.id).expect(404);
    }
    const input = {
      mode: "detail",
      date: "2026-10-01",
      includeEstimates: false,
      markup: 0,
      reserve: 0,
      margin: 2000,
      amounts: [],
      prices: [],
      work: [{ name: "Montage", minutes: null, hourly: null, count: null, reason: "" }],
    };
    const save = {
      firmId,
      name: "Angebot intern",
      version: 0,
      input,
      counts: data.counts,
      materialId: report.id,
      bookId: book.id,
    };
    await h.call(rival, "put", path, save).expect(409);
    const rivalFirm = (await view(rival)).firm?.id;
    if (!rivalFirm) {
      throw Error("Zweite Firma fehlt");
    }
    await h.call(rival, "put", path, { ...save, firmId: rivalFirm }).expect(404);
    await h
      .call(editor, "put", path, { ...save, counts: { ...data.counts, device: 9 } })
      .expect(409);
    await h.call(editor, "put", path, { ...save, bookId: null }).expect(422);
    await h
      .call(editor, "put", path, {
        ...save,
        input: {
          ...input,
          prices: [{ articleId: article.id, cents: 0, discount: null, reason: "" }],
        },
      })
      .expect(422);
    await h
      .call(editor, "put", path, {
        ...save,
        input: { ...input, work: input.work.map((w) => ({ ...w, hourly: 20_000 })) },
      })
      .expect(422);
    const stale = costView.parse(
      (
        await h
          .call(editor, "put", path, { ...save, input: { ...input, date: "2027-10-01" } })
          .expect(200)
      ).body,
    );
    expect(stale.result.total).toBeNull();
    const publish = {
      firmId,
      estimateId: stale.id,
      title: "Angebot",
      version: 0,
      detail: "groups",
      baseId: null,
      confirmed: true,
    };
    await h.call(editor, "post", offers, publish).expect(422);
    const calc = costView.parse(
      (await h.call(editor, "put", path, { ...save, version: 1 }).expect(200)).body,
    );
    expect(calc.result).toMatchObject({ material: 10_800, labor: 6500, total: 21_625, open: [] });
    const get = path + "/estimates/" + calc.id;
    await a.waitFor(eventFor("cost_estimate"), 4000);
    await h.call(editor, "put", path, save).expect(409);
    expect((await h.call(editor, "get", get).expect(200)).body).toEqual(calc);
    for (const who of [rival, owner]) {
      await h.call(who, "get", get).expect(404);
      expect(await view(who)).toMatchObject({ estimates: [], books: [], offers: [] });
    }
    const release = { ...publish, estimateId: calc.id };
    await h.call(editor, "post", offers, { ...release, confirmed: false }).expect(400);
    await h.call(rival, "post", offers, { ...release, firmId: rivalFirm }).expect(404);
    const released = offerView.parse(
      (await h.call(editor, "post", offers, release).expect(201)).body,
    );
    expect(released.document).toMatchObject({
      detail: "groups",
      total: 21_625,
      rows: [
        { label: "Material", cents: 13_500 },
        { label: "Leistungen", cents: 8125 },
      ],
    });
    await h.call(editor, "post", offers, release).expect(409);
    const customer = await h.call(owner, "get", offers + "/" + released.id).expect(200);
    expect(customer.body).toEqual(released);
    const seller = await view(owner);
    expect(seller).toMatchObject({
      firm: null,
      counts: null,
      materials: [],
      offers: [{ id: released.id, total: 21_625 }],
    });
    expect(customer.text + JSON.stringify(seller)).not.toMatch(
      /intern|Einkauf|hourly|discount|margin|EK-1|10800|13000|Montage|estimateId/,
    );
    await h.call(rival, "get", offers + "/" + released.id).expect(404);
    expect((await view(rival)).offers).toHaveLength(0);
    const budget = {
      ...save,
      version: 2,
      bookId: null,
      materialId: null,
      input: { ...input, mode: "budget", work: [], amounts: [{ label: "Service", cents: 20_000 }] },
    };
    const after = costView.parse((await h.call(editor, "put", path, budget).expect(200)).body);
    const more = {
      ...release,
      version: 1,
      estimateId: after.id,
      detail: "total",
      baseId: released.id,
      title: "Mit Service",
    };
    await h.call(editor, "post", offers, { ...more, baseId: crypto.randomUUID() }).expect(404);
    const result = await h.call(editor, "post", offers, more).expect(201);
    expect(result.body).toMatchObject({
      version: 2,
      supplement: { version: 1, total: 21_625, difference: 3375 },
      document: { total: 25_000, rows: [] },
    });
    expect((await h.call(owner, "get", offers + "/" + released.id).expect(200)).body).toEqual(
      released,
    );
    await b.waitFor(eventFor("customer_offer"), 4000);
    expect(
      b.messages.some(eventFor("price_book")) || b.messages.some(eventFor("cost_estimate")),
    ).toBe(false);
    expect(
      c.messages.some(
        (m) =>
          m.type === "event" &&
          ["price_book", "cost_estimate", "customer_offer"].includes(m.event.entity),
      ),
    ).toBe(false);
    const again = await connect(h, "plan@engineering.example");
    try {
      await again.waitFor(isReady);
      again.send({ type: "resume", after: cursor });
      await again.waitFor(eventFor("cost_estimate"), 4000);
    } finally {
      await again.close();
    }
    const entities = ["price_book", "cost_estimate", "customer_offer"];
    const audit = await h.database.admin.query(
      "select entity from audit_log where entity=any($1)",
      [entities],
    );
    expect(audit.rows).toEqual([]);
    const events = await h.database.admin.query("select * from domain_event where entity=any($1)", [
      entities,
    ]);
    expect(events.rows).toHaveLength(6);
    for (const needle of [
      book.id,
      calc.id,
      released.id,
      "intern",
      "hourly",
      "Einkauf",
      "priceReference",
    ]) {
      expect(JSON.stringify(events.rows)).not.toContain(needle);
    }
    const db = await h.database.app.pool.connect();
    try {
      await db.query("begin");
      await db.query("select set_config('app.tenant_id',$1,true)", [h.tenant]);
      const check = async () =>
        (
          await db.query(
            "select id from price_book union all select id from cost_estimate union all select id from customer_offer",
          )
        ).rowCount;
      expect(await check()).toBe(0);
      await db.query(
        "select set_config('app.cost_company',(select company_id::text from tenant_member where user_id=$1),true)",
        [rivalId],
      );
      expect(await check()).toBe(0);
      await db.query("select set_config('app.cost_customer','yes',true)");
      expect(await check()).toBe(2);
      await db.query("select set_config('app.tenant_id',$1,true)", [h.database.tenantB]);
      expect(await check()).toBe(0);
    } finally {
      await db.query("rollback");
      db.release();
    }
    const detail = offerView.parse(
      (
        await h
          .call(editor, "post", offers, { ...release, version: 2, detail: "lines" })
          .expect(201)
      ).body,
    );
    expect(detail.document.rows.map((row) => row.label)).toContain("Montage");
    await h.database.admin.query(
      "update tenant_member set display_name='Neue Person' where display_name=$1",
      ["plan@engineering.example"],
    );
    const ownHistory = await view(editor);
    expect(ownHistory.estimates).toHaveLength(3);
    expect(ownHistory.releases).toContainEqual({
      offerId: detail.id,
      estimateId: calc.id,
      by: calc.by,
    });
    expect((await view(owner)).releases).toEqual([]);
    expect((await h.call(editor, "get", get).expect(200)).body).toEqual(calc);
    expect((await h.call(editor, "get", prices + "/" + book.id).expect(200)).body).toEqual(book);
  } finally {
    await Promise.all([a.close(), b.close(), c.close()]);
  }
}, 60_000);
