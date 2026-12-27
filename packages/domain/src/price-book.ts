import { err, ok } from "./result.ts";
import type { Result } from "./result.ts";

export const COST_BASES = ["device", "point", "function"] as const;
export type CostUnit = (typeof COST_BASES)[number];
export type Price = { reference: string; unit: string; cents: number | null; discount: number };
export type Activity = { name: string; basis: CostUnit; minutes: number; hourly: number | null };
export type PriceBook = {
  name: string;
  source: string;
  validFrom: string;
  validUntil: string;
  prices: Array<Price>;
  activities: Array<Activity>;
};
export const unitLabels = {
  device: "Feldgerät",
  point: "BACnet-Objekt",
  function: "Funktion",
} satisfies Record<CostUnit, string>;
export const MAX_MONEY = 999_999_999_999;
export const MAX_MINUTES = 144_000;
export function parseMoney(value: string) {
  const match = /^(\d{1,10}|\d{1,3}(?:['’]\d{3}){1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const n =
    Number(match[1]?.replaceAll(/['’]/g, "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return n >= 0 && n <= MAX_MONEY ? n : null;
}
export function parsePercent(value: string) {
  const v = parseMoney(value);
  return v !== null && v <= 10_000 ? v : null;
}
export function priceKey(ref: string, unit: string) {
  return JSON.stringify([ref.trim(), unit.trim()]);
}
export const PRICE_SHEETS = ["Liste", "Artikelpreise", "Leistungen"] as const;
const titles = {
  Liste: ["Bezeichnung", "Quelle", "Gültig ab", "Gültig bis", "Währung"],
  Artikelpreise: ["Preisreferenz", "Einheit", "Preis CHF", "Rabatt %"],
  Leistungen: ["Tätigkeit", "Bezug", "Minuten pro Einheit", "CHF pro Stunde"],
};
export function priceBookSheets(book: PriceBook) {
  return [
    {
      name: "Liste",
      columns: titles.Liste,
      rows: [[book.name, book.source, book.validFrom, book.validUntil, "CHF"]],
    },
    {
      name: "Artikelpreise",
      columns: titles.Artikelpreise,
      rows: book.prices.map((p) => [
        p.reference,
        p.unit,
        p.cents === null ? null : p.cents / 100,
        p.discount / 100,
      ]),
    },
    {
      name: "Leistungen",
      columns: titles.Leistungen,
      rows: book.activities.map((a) => [
        a.name,
        unitLabels[a.basis],
        a.minutes,
        a.hourly === null ? null : a.hourly / 100,
      ]),
    },
  ];
}

const text = (s: string, max = 150) => s.trim().length > 0 && s.length <= max && !/\p{Cc}/u.test(s);
function iso(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function validBook(book: PriceBook) {
  return (
    text(book.name) &&
    text(book.source, 500) &&
    iso(book.validFrom) &&
    iso(book.validUntil) &&
    book.validFrom <= book.validUntil &&
    (book.prices.length > 0 || book.activities.length > 0) &&
    book.prices.length <= 20_000 &&
    book.activities.length <= 500 &&
    new Set(book.prices.map((p) => priceKey(p.reference, p.unit))).size === book.prices.length &&
    new Set(book.activities.map((a) => a.name.trim())).size === book.activities.length &&
    book.prices.every(
      (p) =>
        text(p.reference) &&
        text(p.unit, 30) &&
        (p.cents === null ||
          (p.cents >= 0 && p.cents <= MAX_MONEY && Number.isSafeInteger(p.cents))) &&
        p.discount >= 0 &&
        p.discount <= 10_000 &&
        Number.isInteger(p.discount),
    ) &&
    book.activities.every(
      (a) =>
        text(a.name) &&
        Number.isInteger(a.minutes) &&
        a.minutes >= 1 &&
        a.minutes <= MAX_MINUTES &&
        (a.hourly === null ||
          (Number.isInteger(a.hourly) && a.hourly >= 0 && a.hourly <= MAX_MONEY)),
    )
  );
}
type Sheets = ReadonlyMap<string, ReadonlyArray<ReadonlyArray<string>>>;
export const IMPORT_PRICE_STATES = ["Neu", "Geändert", "Unverändert", "Fehler"] as const;
export type ImportedRate = {
  row: number;
  cells: Array<string>;
  status: (typeof IMPORT_PRICE_STATES)[number];
  issue: string | null;
};
type ImportReport = {
  name: string;
  source: string;
  validFrom: string;
  validUntil: string;
  prices: Array<ImportedRate>;
  activities: Array<ImportedRate>;
  definition: PriceBook | null;
  issue: string | null;
  omitted: number;
};
export function readPriceBook(sheets: Sheets, prior?: PriceBook): Result<ImportReport, string> {
  for (const sheet of PRICE_SHEETS) {
    const header = sheets.get(sheet)?.[0];
    if (
      !header ||
      titles[sheet].some((label, i) => header[i]?.trim() !== label) ||
      header.slice(titles[sheet].length).some((s) => s.trim())
    ) {
      return err("Spalten in «" + sheet + "» mit der Vorlage abgleichen.");
    }
  }
  const list =
    sheets
      .get("Liste")
      ?.slice(1)
      .filter((r) => r.some((v) => v.trim())) ?? [];
  const [name = "", source = "", validFrom = "", validUntil = "", currency = ""] = list[0] ?? [];
  if (list.length !== 1 || currency !== "CHF" || list[0]?.slice(5).some((v) => v.trim())) {
    return err("Im Blatt «Liste» genau eine Zeile in CHF angeben.");
  }
  const book: PriceBook = { name, source, validFrom, validUntil, prices: [], activities: [] };
  const prices: Array<ImportedRate> = [],
    activities: Array<ImportedRate> = [];
  const oldPrices = new Map(prior?.prices.map((p) => [priceKey(p.reference, p.unit), p]));
  const oldTasks = new Map(prior?.activities.map((a) => [a.name, a]));
  const unique = new Set<string>();
  const extra = "Weitere Spalten entfernen oder die Vorlage verwenden.";
  for (const [i, row] of (sheets.get("Artikelpreise")?.slice(1) ?? []).entries()) {
    if (!row.some((v) => v.trim())) {
      continue;
    }
    if (row.slice(4).some((v) => v.trim())) {
      return err("Artikelpreise, Zeile " + (i + 2) + ". " + extra);
    }
    const [reference = "", unit = "", price = "", pct = ""] = row;
    const cents = parseMoney(price),
      discount = parsePercent(pct);
    const key = priceKey(reference, unit),
      old = oldPrices.get(key);
    const item: ImportedRate = {
      row: i + 2,
      cells: [reference, unit, price, pct],
      status: !old
        ? "Neu"
        : old.cents === cents && old.discount === discount
          ? "Unverändert"
          : "Geändert",
      issue: null,
    };
    if (
      !text(reference) ||
      !text(unit, 30) ||
      (price.trim() && cents === null) ||
      discount === null ||
      unique.has(key)
    ) {
      item.issue = unique.has(key)
        ? "Preisreferenz und Einheit doppelt."
        : "Referenz, Einheit, Preis und Rabatt prüfen.";
      item.status = "Fehler";
    } else {
      book.prices.push({ reference, unit, cents, discount });
    }
    unique.add(key);
    prices.push(item);
  }
  const seen = new Set<string>();
  for (const [i, row] of (sheets.get("Leistungen")?.slice(1) ?? []).entries()) {
    if (!row.some((v) => v.trim())) {
      continue;
    }
    if (row.slice(4).some((v) => v.trim())) {
      return err("Leistungen, Zeile " + (i + 2) + ". " + extra);
    }
    const [name = "", target = "", duration = "", rate = ""] = row;
    const basis = COST_BASES.find((b) => unitLabels[b] === target);
    const minutes = Number(duration),
      hourly = parseMoney(rate),
      old = oldTasks.get(name);
    const item: ImportedRate = {
      row: i + 2,
      cells: [name, target, duration, rate],
      status: !old
        ? "Neu"
        : old.basis === basis && old.minutes === minutes && old.hourly === hourly
          ? "Unverändert"
          : "Geändert",
      issue: null,
    };
    if (
      !text(name) ||
      !basis ||
      seen.has(name) ||
      !/^\d+$/.test(duration) ||
      minutes < 1 ||
      minutes > MAX_MINUTES ||
      (rate.trim() && hourly === null)
    ) {
      item.issue = seen.has(name)
        ? "Tätigkeit doppelt."
        : "Tätigkeit, Bezug, Minuten und Stundenansatz prüfen.";
      item.status = "Fehler";
    } else {
      book.activities.push({ name, basis, minutes, hourly });
    }
    seen.add(name);
    activities.push(item);
  }
  if (prices.length > 20_000 || activities.length > 500) {
    return err("Maximal 20'000 Artikelpreise und 500 Leistungen pro Liste.");
  }
  const errors = prices.some((p) => p.issue) || activities.some((a) => a.issue);
  const issue =
    !text(name) ||
    !text(source, 500) ||
    !iso(validFrom) ||
    !iso(validUntil) ||
    validFrom > validUntil
      ? "Bezeichnung, Quelle und Gültigkeit prüfen."
      : !prices.length && !activities.length
        ? "Mindestens einen Eintrag erfassen."
        : null;
  const omitted =
    [...oldPrices.keys()].filter((k) => !unique.has(k)).length +
    [...oldTasks.keys()].filter((k) => !seen.has(k)).length;
  return ok({
    name,
    source,
    validFrom,
    validUntil,
    prices,
    activities,
    definition: !issue && !errors && validBook(book) ? book : null,
    issue,
    omitted,
  });
}
