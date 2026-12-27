import {
  err,
  ok,
  parseMoney,
  parsePercent,
  MAX_MINUTES,
  validBook,
  priceKey,
} from "@infralink/domain";
import type { PriceBook, CostUnit, CostCounts, CostInput, Result } from "@infralink/domain";
type PriceRow = { id: string; reference: string; unit: string; price: string; discount: string };
type ActivityRow = {
  id: string;
  name: string;
  basis: CostUnit | "";
  minutes: string;
  hourly: string;
};
export type BookForm = {
  name: string;
  source: string;
  validFrom: string;
  validUntil: string;
  prices: Array<PriceRow>;
  activities: Array<ActivityRow>;
};
type Patch = { articleId: string; price: string; discount: string; reason: string };
type Work = { name: string; minutes: string; hourly: string; count: string; reason: string };
type Amount = { id: string; label: string; price: string };
export type Form = {
  name: string;
  bookId: string;
  materialId: string;
  date: string;
  mode: CostInput["mode"];
  counts: CostCounts;
  includeEstimates: boolean;
  prices: Array<Patch>;
  work: Array<Work>;
  amounts: Array<Amount>;
  margin: string;
  reserve: string;
  markup: string;
};
export type CostValues = {
  name: string;
  materialId: string | null;
  bookId: string | null;
  input: CostInput;
  counts: CostCounts;
};
function amount(v: number | null) {
  return v === null ? "" : (v / 100).toFixed(2);
}
function today() {
  const t = new Date();
  return [
    t.getFullYear(),
    String(t.getMonth() + 1).padStart(2, "0"),
    String(t.getDate()).padStart(2, "0"),
  ].join("-");
}
export function beginCost(mode: Form["mode"], counts: CostCounts): Form {
  return {
    name: "",
    date: today(),
    mode,
    counts,
    includeEstimates: false,
    bookId: "",
    materialId: "",
    amounts: mode === "budget" ? [{ id: crypto.randomUUID(), label: "", price: "" }] : [],
    work: [],
    prices: [],
    margin: "0",
    reserve: "0",
    markup: "0",
  };
}
export function createDraft({ name, input, counts, bookId, materialId }: CostValues): Form {
  return {
    name,
    date: input.date,
    mode: input.mode,
    counts,
    bookId: bookId ?? "",
    materialId: materialId ?? "",
    includeEstimates: input.includeEstimates,
    prices: input.prices.map((p) => ({
      articleId: p.articleId,
      price: amount(p.cents),
      discount: amount(p.discount),
      reason: p.reason,
    })),
    work: input.work.map((w) => ({
      name: w.name,
      minutes: String(w.minutes ?? ""),
      hourly: amount(w.hourly),
      count: String(w.count ?? ""),
      reason: w.reason,
    })),
    amounts: input.amounts.map((a) => ({
      id: crypto.randomUUID(),
      label: a.label,
      price: amount(a.cents),
    })),
    margin: amount(input.margin),
    markup: amount(input.markup),
    reserve: amount(input.reserve),
  };
}
const text = (value: string, max = 150) =>
  value.trim().length > 0 && value.length <= max && !/\p{Cc}/u.test(value);
function integer(s: string, min: number, max: number) {
  const n = Number(s);
  return /^\d+$/.test(s.trim()) && n >= min && n <= max ? n : null;
}
export type FieldProblem = { row: string; name: string; message: string };
function problem(name: string, message: string, row = "") {
  return err({ row, name, message });
}
export function parseDraft(d: Form): Result<CostValues, FieldProblem> {
  const name = d.name.trim();
  if (!text(name) || !d.date || !/^\d{4}-\d\d-\d\d$/.test(d.date)) {
    return problem(!text(name) ? "name" : "date", "Bezeichnung und Stichtag angeben.");
  }
  if (d.mode === "detail" && (!d.bookId || !d.materialId)) {
    return problem("", "Materialstand und Preisliste auswählen.");
  }
  const markup = parsePercent(d.markup),
    reserve = parsePercent(d.reserve),
    margin = parsePercent(d.margin);
  if (markup === null || reserve === null || margin === null || margin >= 10_000) {
    return problem(
      markup === null ? "markup" : reserve === null ? "reserve" : "margin",
      "Zuschlag und Reserve von 0 bis 100 %, Zielmarge von 0 bis 99.99 % angeben.",
    );
  }
  const input: CostInput = {
    mode: d.mode,
    date: d.date,
    markup,
    reserve,
    margin,
    includeEstimates: d.includeEstimates,
    amounts: [],
    prices: [],
    work: [],
  };
  const names = new Set<string>();
  if (d.mode === "budget" && !d.amounts.length) {
    return problem("", "Mindestens eine Pauschale angeben.");
  }
  for (const [i, a] of d.amounts.entries()) {
    const label = a.label.trim(),
      cents = parseMoney(a.price);
    if (!text(label) || names.has(label) || (a.price.trim() && cents === null)) {
      return problem(
        !text(label) || names.has(label) ? "label" : "price",
        "Pauschale " +
          (i + 1) +
          " · Eindeutige Bezeichnung und CHF mit höchstens zwei Dezimalstellen angeben oder Betrag offen lassen.",
        a.id,
      );
    }
    names.add(label);
    input.amounts.push({ label, cents });
  }
  for (const [i, p] of d.prices.entries()) {
    const cents = parseMoney(p.price),
      discount = parsePercent(p.discount);
    if (
      (p.price.trim() && cents === null) ||
      (p.discount.trim() && discount === null) ||
      (cents === null && discount === null) ||
      !text(p.reason, 500)
    ) {
      return problem(
        p.discount.trim() && discount === null
          ? "discount"
          : !text(p.reason, 500)
            ? "reason"
            : "price",
        "Projektpreis " + (i + 1) + " · Preis oder Rabatt und einen Grund angeben.",
        p.articleId,
      );
    }
    input.prices.push({ articleId: p.articleId, cents, discount, reason: p.reason.trim() });
  }
  for (const a of d.work) {
    const minutes = integer(a.minutes, 1, MAX_MINUTES),
      hourly = parseMoney(a.hourly),
      count = integer(a.count, 0, 1_000_000);
    if (
      (a.minutes.trim() && minutes === null) ||
      (a.hourly.trim() && hourly === null) ||
      (a.count.trim() && count === null)
    ) {
      return problem(
        a.minutes.trim() && minutes === null
          ? "minutes"
          : a.hourly.trim() && hourly === null
            ? "hourly"
            : "count",
        a.name +
          " · Ganze Anzahl und Minuten sowie einen Stundenansatz mit maximal zwei Dezimalstellen angeben.",
        a.name,
      );
    }
    if ((minutes !== null || hourly !== null || count !== null) && !text(a.reason, 500)) {
      return problem("reason", a.name + " · Abweichung von der Liste begründen.", a.name);
    }
    input.work.push({ name: a.name, minutes, hourly, count, reason: a.reason.trim() });
  }
  return ok({
    name,
    bookId: d.bookId || null,
    materialId: d.materialId || null,
    counts: d.counts,
    input,
  });
}
export function editBook(book?: PriceBook): BookForm {
  return {
    name: book?.name ?? "",
    validFrom: book?.validFrom ?? today(),
    validUntil: book?.validUntil ?? "",
    source: book?.source ?? "",
    prices:
      book?.prices.map((p) => ({
        id: crypto.randomUUID(),
        reference: p.reference,
        unit: p.unit,
        price: amount(p.cents),
        discount: amount(p.discount),
      })) ?? [],
    activities:
      book?.activities.map((a) => ({
        id: crypto.randomUUID(),
        name: a.name,
        basis: a.basis,
        minutes: String(a.minutes),
        hourly: amount(a.hourly),
      })) ?? [],
  };
}
export function parseBook(form: BookForm): Result<PriceBook, FieldProblem> {
  const book: PriceBook = {
    name: form.name.trim(),
    source: form.source.trim(),
    validFrom: form.validFrom,
    validUntil: form.validUntil,
    prices: [],
    activities: [],
  };
  if (
    !text(book.name) ||
    !text(book.source, 500) ||
    !book.validFrom ||
    !book.validUntil ||
    book.validFrom > book.validUntil
  ) {
    return problem(
      !text(book.name)
        ? "name"
        : !text(book.source, 500)
          ? "source"
          : !book.validFrom
            ? "validFrom"
            : "validUntil",
      "Bezeichnung, Quelle und gültigen Zeitraum angeben.",
    );
  }
  const seen = new Set<string>();
  for (const [i, p] of form.prices.entries()) {
    const reference = p.reference.trim(),
      unit = p.unit.trim(),
      key = priceKey(reference, unit),
      cents = parseMoney(p.price),
      discount = parsePercent(p.discount);
    if (
      !text(reference) ||
      !text(unit, 30) ||
      seen.has(key) ||
      (p.price.trim() && cents === null) ||
      discount === null
    ) {
      return problem(
        !text(reference) || seen.has(key)
          ? "reference"
          : !text(unit, 30)
            ? "unit"
            : discount === null
              ? "discount"
              : "price",
        "Artikelpreis " +
          (i + 1) +
          " · Eindeutige Referenz mit Einheit, Preis in CHF und Rabatt von 0 bis 100 % angeben.",
        p.id,
      );
    }
    seen.add(key);
    book.prices.push({ reference, unit, cents, discount });
  }
  seen.clear();
  for (const [i, a] of form.activities.entries()) {
    const name = a.name.trim(),
      minutes = integer(a.minutes, 1, MAX_MINUTES),
      hourly = parseMoney(a.hourly);
    if (!a.basis) {
      return problem("basis", "Bezug der Leistung auswählen.", a.id);
    }
    if (!text(name) || seen.has(name) || minutes === null || (a.hourly.trim() && hourly === null)) {
      return problem(
        !text(name) || seen.has(name) ? "name" : minutes === null ? "minutes" : "hourly",
        "Leistung " +
          (i + 1) +
          " · Eindeutige Bezeichnung, ganze Minuten von 1 bis " +
          MAX_MINUTES +
          " und Stundenansatz prüfen.",
        a.id,
      );
    }
    seen.add(name);
    book.activities.push({ name, basis: a.basis, minutes, hourly });
  }
  return validBook(book)
    ? ok(book)
    : problem(
        "",
        "Mindestens einen Eintrag erfassen. Maximal 20'000 Preise und 500 Leistungen pro Liste.",
      );
}
