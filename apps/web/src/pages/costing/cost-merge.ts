import { priceKey, unitLabels } from "@infralink/domain";
import { compareFields } from "../../drafts/merge-fields.ts";
import type { Decisions } from "../../drafts/merge-fields.ts";
import type { BookForm, Form } from "./cost-form.ts";
type Three<T> = { base: T; mine: T; theirs: T };
function read<T, U>(t: Three<T>, get: (v: T) => U): Three<U> {
  return { base: get(t.base), mine: get(t.mine), theirs: get(t.theirs) };
}
/** Die Artikelreferenz mit Einheit, der Tätigkeitsname oder die Pauschale bleiben über Versionen vergleichbar.
 * Schon im Entwurf vorhandene Duplikate nie beim Abgleich verschlucken. */
function match<T extends object>(items: Array<T>, key: (v: T) => string) {
  const seen = new Map<string, number>();
  return items.map((v) => {
    const label = key(v);
    const occurrence = seen.get(label) ?? 0;
    seen.set(label, occurrence + 1);
    return { ...v, id: JSON.stringify([label, occurrence]) };
  });
}
export function mergeBook(base: BookForm, mine: BookForm, theirs: BookForm, decisions: Decisions) {
  const { field, rows, summary } = compareFields(decisions);
  const group = { base, mine, theirs };
  const prices = rows(
    "prices",
    read(group, (s) => match(s.prices, (p) => priceKey(p.reference, p.unit))),
    (p) => "Artikelpreis · " + p.reference + " / " + p.unit,
    (p) => [p.price + " CHF", p.discount + " %"].join(" · "),
    (key, t) => ({
      ...t.mine,
      price: field(
        key + "/price",
        t.mine.reference + " / " + t.mine.unit + " · Preis CHF",
        read(t, (v) => v.price),
      ),
      discount: field(
        key + "/discount",
        t.mine.reference + " / " + t.mine.unit + " · Rabatt %",
        read(t, (v) => v.discount),
      ),
    }),
  );
  const activities = rows(
    "tasks",
    read(group, (s) => match(s.activities, (a) => a.name.trim())),
    (a) => "Leistung · " + a.name,
    (a) =>
      [a.basis ? unitLabels[a.basis] : "Offen", a.minutes + " min", a.hourly + " CHF/h"].join(
        " · ",
      ),
    (key, t) => ({
      ...t.mine,
      basis: field(
        key + "/basis",
        t.mine.name + " · Bezug",
        read(t, (v) => v.basis),
        (v) => (v ? unitLabels[v] : "Offen"),
      ),
      minutes: field(
        key + "/minutes",
        t.mine.name + " · Minuten",
        read(t, (v) => v.minutes),
      ),
      hourly: field(
        key + "/hourly",
        t.mine.name + " · CHF/h",
        read(t, (v) => v.hourly),
      ),
    }),
  );
  const value: BookForm = {
    name: field(
      "name",
      "Bezeichnung",
      read(group, (v) => v.name),
    ),
    source: field(
      "source",
      "Quelle",
      read(group, (v) => v.source),
    ),
    validFrom: field(
      "from",
      "Gültig ab",
      read(group, (v) => v.validFrom),
    ),
    validUntil: field(
      "until",
      "Gültig bis",
      read(group, (v) => v.validUntil),
    ),
    prices,
    activities,
  };
  return { ...summary(), value };
}
export function mergeCalculation(base: Form, mine: Form, theirs: Form, decisions: Decisions) {
  const { field, rows, summary } = compareFields(decisions);
  const t = { base, mine, theirs };
  if (
    [theirs, mine].some(
      (v) => v.mode !== base.mode || v.bookId !== base.bookId || v.materialId !== base.materialId,
    )
  ) {
    // Beim Wechsel der Basis gehören Mengen und Überschreibungen zusammen.
    const value = field(
      "basis",
      "Kalkulation samt Grundlage",
      t,
      (v) => v.name + " · " + (v.mode === "budget" ? "Budget" : "Detail") + " · " + v.date,
    );
    return { ...summary(), value };
  }
  const amounts = rows(
    "amounts",
    read(t, (v) => match(v.amounts, (a) => a.label.trim())),
    (a) => "Pauschale · " + a.label,
    (a) => a.price + " CHF",
    (key, a) => ({
      ...a.mine,
      price: field(
        key + "/price",
        a.mine.label + " · CHF",
        read(a, (r) => r.price),
      ),
    }),
  );
  const prices = rows(
    "prices",
    read(t, (v) => match(v.prices, (p) => p.articleId)),
    (p) => "Projektpreis · " + p.articleId,
    (p) => [p.price, p.discount, p.reason].join(" · "),
    (key, p) => ({
      ...p.mine,
      price: field(
        key + "/price",
        "Preis CHF · " + p.mine.reason,
        read(p, (r) => r.price),
      ),
      discount: field(
        key + "/discount",
        "Rabatt % · " + p.mine.reason,
        read(p, (r) => r.discount),
      ),
      reason: field(
        key + "/reason",
        "Grund für Projektpreis",
        read(p, (r) => r.reason),
      ),
    }),
  );
  const work = rows(
    "work",
    read(t, (v) => match(v.work, (w) => w.name)),
    (w) => "Tätigkeit · " + w.name,
    (w) => [w.count, w.minutes, w.hourly, w.reason].join(" · "),
    (key, w) => ({
      ...w.mine,
      count: field(
        key + "/count",
        w.mine.name + " · Anzahl",
        read(w, (r) => r.count),
      ),
      minutes: field(
        key + "/min",
        w.mine.name + " · Minuten",
        read(w, (r) => r.minutes),
      ),
      hourly: field(
        key + "/hourly",
        w.mine.name + " · CHF/h",
        read(w, (r) => r.hourly),
      ),
      reason: field(
        key + "/reason",
        w.mine.name + " · Grund",
        read(w, (r) => r.reason),
      ),
    }),
  );
  const value: Form = {
    ...mine,
    name: field(
      "name",
      "Bezeichnung",
      read(t, (r) => r.name),
    ),
    date: field(
      "date",
      "Stichtag",
      read(t, (r) => r.date),
    ),
    includeEstimates: field(
      "estimated",
      "Schätzmengen",
      read(t, (r) => r.includeEstimates),
    ),
    markup: field(
      "markup",
      "Zuschlag %",
      read(t, (r) => r.markup),
    ),
    reserve: field(
      "reserve",
      "Reserve %",
      read(t, (r) => r.reserve),
    ),
    margin: field(
      "margin",
      "Zielmarge %",
      read(t, (r) => r.margin),
    ),
    amounts,
    prices,
    work,
  };
  return { ...summary(), value };
}
