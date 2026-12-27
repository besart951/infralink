import { expect, test } from "vite-plus/test";
import { createDraft, parseDraft, editBook, parseBook, beginCost } from "./cost-form.ts";
import { offerSheets, offerParagraphs } from "./cost-output.ts";
import type { Offer } from "../../api/cost-queries.ts";
test("FA-820 · Schweizer Beträge, offenes Budget und eine nicht numerische Angabe unterscheiden", () => {
  const form = beginCost("budget", { device: 1, point: 3, function: 1 });
  const budget = {
    ...form,
    name: "Kleinauftrag",
    date: "2026-09-02",
    amounts: [{ id: "1", label: "Montage", price: "1’200,25" }],
    margin: "16,50",
  };
  const read = parseDraft(budget);
  if (!read.ok) {
    throw Error(read.error.message);
  }
  expect(read.value.input.amounts).toEqual([{ label: "Montage", cents: 120_025 }]);
  expect(read.value.input.margin).toBe(1650);
  expect(parseDraft({ ...budget, margin: "100" }).ok).toBe(false);
  const price = (p: string) =>
    parseDraft({ ...budget, amounts: [{ id: "2", label: "Leistung", price: p }] });
  expect(price("1.234").ok).toBe(false);
  expect(price("")).toMatchObject({ ok: true, value: { input: { amounts: [{ cents: null }] } } });
  expect(price("0")).toMatchObject({ ok: true, value: { input: { amounts: [{ cents: 0 }] } } });
  expect(parseDraft(createDraft(read.value))).toEqual(read);
});
test("T-27 · Einheiten und Ansätze gehen bei der Überarbeitung einer Liste nicht verloren", () => {
  const book = {
    name: "Liste 2",
    source: "P",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    prices: [{ unit: "m", reference: "1", cents: 3007, discount: 505 }],
    activities: [{ name: "Montage", basis: "point" as const, minutes: 7, hourly: 4050 }],
  };
  const edit = editBook(book);
  expect(parseBook(edit)).toEqual({ ok: true, value: book });
  expect(parseBook({ ...edit, prices: [...edit.prices, ...edit.prices] }).ok).toBe(false);
  expect(
    parseBook({ ...edit, activities: edit.activities.map((a) => ({ ...a, hourly: "invalid" })) })
      .ok,
  ).toBe(false);
});
test("FA-820 · Offertenausgaben beschränken sich auf die freigegebenen Felder und Nachtragsdifferenz", () => {
  const extra = {
    id: "abc",
    version: 2,
    title: "Inbetriebnahme",
    at: "2026-04-05T12:00:00.000Z",
    projectName: "Projekt",
    companyName: "Anbieter",
    supplement: { title: "Basis", version: 1, total: 10_200, difference: 40 },
    document: {
      detail: "lines" as const,
      total: 10_240,
      rows: [{ label: "Fühler", quantity: 1000, unit: "Stk.", cents: 10_240, minutes: 90 }],
    },
    internal: "Privat",
  };
  const offer: Offer = extra;
  const out = JSON.stringify([offerSheets(offer), offerParagraphs(offer)]);
  expect(out).not.toMatch(/Privat|minutes|abc/);
  expect(out).toContain("Fühler");
  expect(out).toContain("Basis");
  expect(out).toContain("102.40");
  expect(out).toContain("0.40");
});

import { mergeBook, mergeCalculation } from "./cost-merge.ts";
test("FA-708 · Feldweise Auswahl auch bei neu eingelesenen Zeilen und verschiedenen Konflikten", () => {
  const base = editBook({
    name: "Montage",
    source: "Katalog",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    prices: [{ reference: "K", unit: "m", cents: 450, discount: 0 }],
    activities: [{ name: "Werkstatt", basis: "point", minutes: 5, hourly: 8000 }],
  });
  const left = {
    ...base,
    name: "Meine",
    prices: base.prices.map((r) => ({ ...r, price: "5.00" })),
  };
  const right = {
    ...base,
    name: "Neu",
    prices: base.prices.map((r) => ({
      ...r,
      id: crypto.randomUUID(),
      price: "4.75",
      discount: "5.00",
    })),
    activities: base.activities.map((a) => ({ ...a, id: crypto.randomUUID(), minutes: "8" })),
  };
  const next = mergeBook(base, left, right, {});
  expect(next.pending).toBe(2);
  const choices = Object.fromEntries(
    next.conflicts.map((c) => [c.key, c.mine === "5.00" ? ("mine" as const) : ("theirs" as const)]),
  );
  const done = mergeBook(base, left, right, choices);
  expect(done.pending).toBe(0);
  expect(done.value).toMatchObject({
    name: "Neu",
    prices: [{ price: "5.00", discount: "5.00" }],
    activities: [{ minutes: "8" }],
  });
  const budget = beginCost("budget", { device: 0, point: 0, function: 0 });
  budget.amounts = [{ id: "1", label: "P", price: "100" }];
  const choice = mergeCalculation(
    budget,
    { ...budget, markup: "5", amounts: [{ id: "1", label: "P", price: "200" }] },
    { ...budget, reserve: "10", amounts: [{ id: "2", label: "P", price: "150" }] },
    {},
  );
  expect(choice.pending).toBe(1);
  expect(choice.value).toMatchObject({ markup: "5", reserve: "10", amounts: [{ price: "200" }] });
});

test("FA-554 · Fehler weisen auf eine bestimmte Zeile und deren Feld", () => {
  const form = editBook({
    name: "Sätze",
    source: "Quelle",
    validFrom: "2026-01-01",
    validUntil: "2028-01-01",
    prices: Array.from({ length: 18 }, (_, index) => ({
      reference: "A" + index,
      unit: "m",
      cents: 100,
      discount: 0,
    })),
    activities: [],
  });
  const bad = form.prices[10];
  if (!bad) {
    throw Error("Daten fehlen");
  }
  bad.price = "12.001";
  expect(parseBook(form)).toMatchObject({ ok: false, error: { name: "price", row: bad.id } });
  const input = beginCost("budget", { device: 2, point: 3, function: 1 });
  input.name = "X";
  input.margin = "100";
  expect(parseDraft(input)).toMatchObject({ ok: false, error: { name: "margin" } });
});
