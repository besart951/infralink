import { test, expect } from "vite-plus/test";
import {
  calculateCost,
  offerDocument,
  readPriceBook,
  priceBookSheets,
  parseMoney,
  parsePercent,
  priceKey,
  costChanges,
} from "../src/index.ts";
import type { PriceBook, CostInput, CostBasis, MaterialTotal } from "../src/index.ts";
const book: PriceBook = {
  name: "Intern",
  source: "Angebot K",
  validFrom: "2026-12-01",
  validUntil: "2026-12-31",
  prices: [{ reference: "P1", unit: "Stk.", cents: 5000, discount: 1000 }],
  activities: [
    { name: "Montage", basis: "device", minutes: 30, hourly: 8000 },
    { name: "Inbetriebnahme", basis: "point", minutes: 15, hourly: 4000 },
    { name: "Funktionstest", basis: "function", minutes: 10, hourly: 6000 },
  ],
};
const target: MaterialTotal = {
  manual: 1000,
  confirmed: 1000,
  estimated: 3000,
  article: {
    id: "id",
    version: 1,
    familyId: "k",
    definition: {
      manufacturer: "F",
      model: "Klemme",
      unit: "Stk.",
      number: "K-10",
      supplier: "Intern",
      priceReference: "P1",
      datasheet: "Blatt 1",
      accessories: [],
      alternatives: [],
    },
  },
};
const basis: CostBasis = { book, totals: [target], counts: { device: 2, point: 8, function: 1 } };
const input: CostInput = {
  mode: "detail",
  date: "2026-12-10",
  includeEstimates: false,
  markup: 1000,
  reserve: 500,
  margin: 2000,
  amounts: [],
  prices: [],
  work: book.activities.map((a) => ({
    name: a.name,
    minutes: null,
    hourly: null,
    count: null,
    reason: "",
  })),
};
test("FA-820 · Beträge, Prozente und Rechnung mit Rappen und Hundertstel Prozent", () => {
  expect(parseMoney("1'580.05")).toBe(158_005);
  expect(parseMoney("0")).toBe(0);
  expect(parseMoney("0.001")).toBeNull();
  expect(parsePercent("12,25")).toBe(1225);
  expect(parsePercent("100.01")).toBeNull();
  const result = calculateCost(input, basis);
  expect(result.open).toEqual([]);
  expect(result).toMatchObject({
    material: 9000,
    labor: 17_000,
    net: 26_000,
    markup: 2600,
    reserve: 1430,
    margin: 7508,
    total: 37_538,
  });
  expect(calculateCost({ ...input, includeEstimates: true }, basis).material).toBe(22_500);
});
test("FA-820 · Fehlende Quelle, Einheit, Datum und fehlender Preis machen den Betrag offen", () => {
  for (const book0 of [
    null,
    { ...book, prices: [] },
    { ...book, prices: [{ reference: "P1", unit: "m", cents: 0, discount: 0 }] },
    { ...book, validUntil: "2026-12-09" },
  ]) {
    const r = calculateCost(input, { ...basis, book: book0 });
    expect(r.open.length).toBeGreaterThan(0);
    expect(r.total).toBeNull();
    expect(offerDocument(r, "total")).toBeNull();
  }
  const price = { articleId: "id", cents: 0, discount: 0, reason: "Im Lieferumfang enthalten" };
  const missed = { ...basis, book: { ...book, prices: [] } };
  expect(calculateCost({ ...input, prices: [price] }, missed).material).toBe(0);
  expect(calculateCost({ ...input, prices: [{ ...price, reason: "" }] }, missed).total).toBeNull();
});
test("T-27 · Projektansatz ändert keine Firmenliste. Budget und Standvergleich mit ausgewiesenen Abgängen", () => {
  const draft = calculateCost(
    {
      ...input,
      work: [{ name: "Montage", minutes: 60, hourly: 11_000, count: 3, reason: "Sondermontage" }],
    },
    basis,
  );
  expect(draft.labor).toBe(33_000);
  expect(book.activities[0]?.minutes).toBe(30);
  const budget = calculateCost(
    {
      ...input,
      mode: "budget",
      markup: 0,
      reserve: 0,
      margin: 0,
      work: [],
      amounts: [{ label: "Pauschal", cents: 15_000 }],
    },
    null,
  );
  expect(budget.total).toBe(15_000);
  const comparison = costChanges(budget, draft);
  expect(comparison.difference).toBe((draft.total ?? 0) - 15_000);
  expect(comparison.rows.find((r) => r.label === "Pauschal")?.delta).toBe(-15_000);
});
test("T-27 · Nur freigegebene Verkaufssicht, ohne interne Werte und mit passender Rappensumme je Tiefe", () => {
  const cost = calculateCost(input, basis);
  for (const detail of ["total", "groups", "lines"] as const) {
    const offer = offerDocument(cost, detail);
    if (!offer) {
      throw Error("Offerte fehlt");
    }
    expect(offer.total).toBe(cost.total);
    expect(offer.rows).toHaveLength(detail === "total" ? 0 : detail === "groups" ? 2 : 4);
    if (detail !== "total") {
      expect(offer.rows.reduce((n, row) => n + row.cents, 0)).toBe(cost.total);
    }
    expect(JSON.stringify(offer)).not.toMatch(
      /P1|Angebot K|Intern|5000|discount|hourly|margin|reason|source|reserve|minutes|markup/,
    );
  }
});
test("T-27 · Vollständige Excel-Rückgabe, Gültigkeit, doppelte Preisreferenzen und ungültige Zahlen", () => {
  const sheets = priceBookSheets(book);
  const rows = sheets.map<[string, Array<Array<string>>]>((s) => [
    s.name,
    [s.columns, ...s.rows.map((row) => row.map((v) => String(v ?? "")))],
  ]);
  const read = readPriceBook(new Map(rows));
  expect(read).toMatchObject({ ok: true, value: { definition: book } });
  const prices = rows.find((r) => r[0] === "Artikelpreise")?.[1];
  if (!prices?.[1]) {
    throw Error("Preise");
  }
  expect(priceKey("P1", "Stk.")).not.toBe(priceKey("P1", "m"));
  prices.push([...prices[1]]);
  expect(readPriceBook(new Map(rows))).toMatchObject({ ok: true, value: { definition: null } });
  prices.pop();
  prices[1][2] = "abc";
  expect(readPriceBook(new Map(rows))).toMatchObject({ ok: true, value: { definition: null } });
});

test("FA-820 · Eine Überschreibung für reine Schätzmengen muss bei Ausschluss geklärt werden", () => {
  const calc = calculateCost(
    { ...input, prices: [{ articleId: "id", cents: 1000, discount: null, reason: "Teilauftrag" }] },
    { ...basis, totals: [{ ...target, manual: 0, confirmed: 0 }] },
  );
  expect(calc.total).toBeNull();
  expect(calc.open.join(" ")).toMatch(/Schätz/);
  expect(offerDocument(calc, "groups")).toBeNull();
});

test("FA-820 · Unbekannte Listenpreise und Stundenansätze bleiben offen, Abweichungen tragen eine eindeutige Herkunft", () => {
  const gap = {
    ...book,
    prices: book.prices.map((p) => ({ ...p, cents: null })),
    activities: book.activities.map((a) => ({ ...a, hourly: null })),
  };
  const sheets = priceBookSheets(gap);
  const parsed = readPriceBook(
    new Map(
      sheets.map((s) => [
        s.name,
        [s.columns, ...s.rows.map((row) => row.map((v) => String(v ?? "")))],
      ]),
    ),
  );
  expect(parsed).toMatchObject({ ok: true, value: { definition: gap } });
  const calc = calculateCost(input, { ...basis, book: gap });
  expect(calc.open).toHaveLength(4);
  expect(calc.lines.every((l) => l.cents === null)).toBe(true);
  expect(offerDocument(calc, "lines")).toBeNull();
  const adjusted = calculateCost(
    {
      ...input,
      prices: [{ articleId: "id", cents: 2000, discount: 0, reason: "Nachlass" }],
      work: input.work.map((w) => ({ ...w, hourly: 0, reason: "Gewährleistung" })),
    },
    basis,
  );
  expect(adjusted.lines[0]?.origin).toMatch(/Projektpreis.*20.00 CHF.*Projektrabatt/);
  expect(adjusted.lines[1]?.origin).toContain("Projektansatz");
  expect(adjusted.open).toHaveLength(0);
});

test("FA-820 · Importbericht 6 · Duplikate und fehlerhafte Reihen bleiben zur Korrektur, Vergleich mit Firmenstand", () => {
  const entries = priceBookSheets(book);
  const data = new Map(
    entries.map((r) => [r.name, [r.columns, ...r.rows.map((a) => a.map((v) => String(v ?? "")))]]),
  );
  const prices = data.get("Artikelpreise");
  if (!prices?.[1]) {
    throw Error("Testpreise");
  }
  prices[1][2] = "17";
  prices.push(["P1", "Stk.", "24", "0"], ["Neu", "m", "", "0"], ["A", "m", "x", "0"]);
  const result = readPriceBook(data, book);
  if (!result.ok) {
    throw Error(result.error);
  }
  expect(result.value.definition).toBeNull();
  expect(result.value.prices.map((p) => p.status)).toEqual(["Geändert", "Fehler", "Neu", "Fehler"]);
  expect(result.value.prices[3]).toMatchObject({ row: 5, cells: ["A", "m", "x", "0"] });
  expect(result.value.activities[0]?.status).toBe("Unverändert");
});
