import { priceKey, validBook, MAX_MONEY, MAX_MINUTES, unitLabels } from "./price-book.ts";
import type { CostUnit, PriceBook } from "./price-book.ts";
import type { MaterialTotal } from "./materials.ts";

export const COST_MODES = ["budget", "detail"] as const;
export const OFFER_VIEWS = ["total", "groups", "lines"] as const;
export type OfferView = (typeof OFFER_VIEWS)[number];
export type CostCounts = Record<CostUnit, number>;
export type CostBasis = {
  book: PriceBook | null;
  totals: Array<MaterialTotal>;
  counts: CostCounts;
};
export type CostInput = {
  mode: (typeof COST_MODES)[number];
  date: string;
  includeEstimates: boolean;
  markup: number;
  reserve: number;
  margin: number;
  amounts: Array<{ label: string; cents: number | null }>;
  prices: Array<{
    articleId: string;
    cents: number | null;
    discount: number | null;
    reason: string;
  }>;
  work: Array<{
    name: string;
    minutes: number | null;
    hourly: number | null;
    count: number | null;
    reason: string;
  }>;
};
export const COST_GROUPS = ["material", "labor", "budget"] as const;
export type CostLine = {
  key: string;
  label: string;
  quantity: number;
  unit: string;
  group: (typeof COST_GROUPS)[number];
  cents: number | null;
  origin: string;
};
export type CostResult = {
  lines: Array<CostLine>;
  open: Array<string>;
  material: number;
  labor: number;
  net: number;
  markup: number;
  reserve: number;
  margin: number;
  total: number | null;
};
const valid = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;
function round(top: bigint, bottom: bigint) {
  return Number((top + bottom / 2n) / bottom);
}
function addMaterial(cost: CostResult, input: CostInput, basis: CostBasis) {
  const prices = new Map(basis.book?.prices.map((p) => [priceKey(p.reference, p.unit), p]));
  const changes = new Map(input.prices.map((p) => [p.articleId, p]));
  if (changes.size !== input.prices.length) {
    cost.open.push("Doppelte Preisüberschreibung.");
  }
  for (const row of basis.totals) {
    const a = row.article,
      d = a.definition;
    const price = prices.get(priceKey(d.priceReference, d.unit));
    const patch = changes.get(a.id);
    changes.delete(a.id);
    const quantity = row.confirmed + row.manual + (input.includeEstimates ? row.estimated : 0);
    if (!quantity) {
      if (patch) {
        cost.open.push(d.number + " · Schätzmenge einbeziehen oder Projektpreis entfernen.");
      }
      continue;
    }
    const cents = patch?.cents ?? price?.cents ?? undefined;
    const discount =
      patch?.discount ??
      price?.discount ??
      (patch?.cents !== null && patch?.cents !== undefined ? 0 : undefined);
    const label = [d.manufacturer, d.number, d.model, "v" + a.version].join(" · ");
    const amount =
      cents !== undefined &&
      discount !== undefined &&
      valid(cents, MAX_MONEY) &&
      valid(discount, 10_000) &&
      valid(quantity, Number.MAX_SAFE_INTEGER)
        ? round(BigInt(quantity) * BigInt(cents) * BigInt(10_000 - discount), 1000n * 10_000n)
        : null;
    if (patch && (!patch.reason.trim() || (patch.cents === null && patch.discount === null))) {
      cost.open.push(label + " · Projektpreis und Grund prüfen.");
    }
    const ref = d.priceReference || "Kein Preisschlüssel";
    if (amount === null) {
      cost.open.push(label + " · Preis für " + ref + " in " + d.unit + " offen.");
    }
    cost.lines.push({
      key: "m/" + a.id,
      group: "material",
      label,
      unit: d.unit,
      quantity,
      cents: amount,
      origin: [
        ref,
        patch && patch.cents !== null ? "Projektpreis" : price ? "Firmenliste" : "Kein Listenpreis",
        cents === undefined ? "Preis offen" : (cents / 100).toFixed(2) + " CHF",
        discount === undefined
          ? null
          : (patch && patch.discount !== null
              ? "Projektrabatt "
              : price
                ? "Listenrabatt "
                : "Rabatt ") +
            discount / 100 +
            " %",
        patch?.reason,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  if (changes.size) {
    cost.open.push("Ein geänderter Artikel fehlt im Materialstand.");
  }
}
function addWork(cost: CostResult, input: CostInput, basis: CostBasis) {
  const tasks = new Map(basis.book?.activities.map((a) => [a.name, a]));
  const seen = new Set<string>();
  for (const task of input.work) {
    const a = tasks.get(task.name);
    if (!a || seen.has(task.name)) {
      cost.open.push("Tätigkeit fehlt oder ist doppelt · " + task.name);
      continue;
    }
    seen.add(task.name);
    const count = task.count ?? basis.counts[a.basis],
      hourly = task.hourly ?? a.hourly,
      minutes = task.minutes ?? a.minutes;
    if (
      (task.count !== null || task.minutes !== null || task.hourly !== null) &&
      !task.reason.trim()
    ) {
      cost.open.push(task.name + " · Projektansatz begründen.");
    }
    if (
      !valid(count, 1_000_000) ||
      (hourly !== null && !valid(hourly, MAX_MONEY)) ||
      !valid(minutes, MAX_MINUTES) ||
      !minutes
    ) {
      cost.open.push(task.name + " · Anzahl, Minuten oder Ansatz ungültig.");
      continue;
    }
    if (hourly === null) {
      cost.open.push(task.name + " · Stundenansatz offen.");
    }
    const amount =
      hourly === null ? null : round(BigInt(count) * BigInt(minutes) * BigInt(hourly), 60n);
    cost.lines.push({
      key: "l/" + a.name,
      group: "labor",
      label: a.name,
      unit: unitLabels[a.basis],
      quantity: count * 1000,
      cents: amount,
      origin: [
        task.count === null ? "Projektmenge" : "Anzahl angepasst",
        task.minutes === null ? "Listenzeit" : "Projektzeit",
        minutes + " min",
        task.hourly === null ? "Listenansatz" : "Projektansatz",
        hourly === null ? "Ansatz offen" : (hourly / 100).toFixed(2) + " CHF/h",
        task.reason,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
}
function budget(cost: CostResult, input: CostInput) {
  if (input.prices.length || input.work.length || input.includeEstimates) {
    cost.open.push("Budget darf nur Pauschalen enthalten.");
  }
  const seen = new Set<string>();
  for (const row of input.amounts) {
    const label = row.label.trim();
    if (!label || seen.has(label)) {
      cost.open.push("Pauschalen eindeutig bezeichnen.");
    }
    seen.add(label);
    if (row.cents === null || !valid(row.cents, MAX_MONEY)) {
      cost.open.push(label + " · Betrag in CHF offen.");
    }
    cost.lines.push({
      key: "b/" + label,
      group: "budget",
      label,
      unit: "Pauschale",
      quantity: 1000,
      cents: row.cents,
      origin: "Budget",
    });
  }
}

export function calculateCost(input: CostInput, basis: CostBasis | null) {
  const cost: CostResult = {
    lines: [],
    open: [],
    material: 0,
    labor: 0,
    net: 0,
    markup: 0,
    reserve: 0,
    margin: 0,
    total: null,
  };
  if (!detailedCost(input.mode)) {
    budget(cost, input);
  } else if (!basis) {
    cost.open.push("Materialstand oder Leistungsliste fehlt.");
  } else {
    const { book } = basis;
    if (!book || !validBook(book) || input.date < book.validFrom || input.date > book.validUntil) {
      cost.open.push("Keine gültige Preis- und Leistungsliste am Stichtag.");
    }
    if (input.amounts.length) {
      cost.open.push("Pauschalen nur im Budget verwenden.");
    }
    addMaterial(cost, input, basis);
    addWork(cost, input, basis);
  }
  if (!cost.lines.some((l) => l.quantity > 0)) {
    cost.open.push("Mindestens eine Position mit Menge erfassen.");
  }
  if (!valid(input.markup, 10_000) || !valid(input.reserve, 10_000) || !valid(input.margin, 9999)) {
    cost.open.push("Prozente prüfen. Die Marge muss unter 100 % liegen.");
    return cost;
  }
  for (const line of cost.lines) {
    if (line.cents === null) {
      continue;
    }
    if (!valid(line.cents, MAX_MONEY) || cost.net + line.cents > MAX_MONEY) {
      cost.open.push("Betragsgrenze überschritten.");
      return cost;
    }
    cost.net += line.cents;
    if (line.group === "material") {
      cost.material += line.cents;
    }
    if (line.group === "labor") {
      cost.labor += line.cents;
    }
  }
  cost.markup = round(BigInt(cost.net) * BigInt(input.markup), 10_000n);
  const sum = cost.net + cost.markup;
  cost.reserve = round(BigInt(sum) * BigInt(input.reserve), 10_000n);
  const subtotal = sum + cost.reserve;
  const total = round(BigInt(subtotal) * 10_000n, BigInt(10_000 - input.margin));
  if (!valid(total, MAX_MONEY)) {
    cost.open.push("Gesamtbetrag zu gross. Ansätze und Prozente prüfen.");
    return cost;
  }
  cost.margin = total - subtotal;
  if (!cost.open.length) {
    cost.total = total;
  }
  return cost;
}
export function costChanges(before: CostResult, after: CostResult) {
  const old = new Map(before.lines.map((l) => [l.key, l]));
  const recent = new Map(after.lines.map((l) => [l.key, l]));
  const rows = [...new Set([...old.keys(), ...recent.keys()])].map((key) => {
    const a = old.get(key),
      b = recent.get(key);
    const previous = a ? a.cents : 0,
      current = b ? b.cents : 0;
    return {
      key,
      label: b?.label ?? a?.label ?? "",
      previous,
      current,
      delta: previous === null || current === null ? null : current - previous,
    };
  });
  return {
    difference: before.total === null || after.total === null ? null : after.total - before.total,
    rows,
  };
}
export type PublicOffer = {
  detail: OfferView;
  total: number;
  rows: Array<{ label: string; quantity: number | null; unit: string | null; cents: number }>;
};
const names = { material: "Material", labor: "Leistungen", budget: "Budget" } satisfies Record<
  CostLine["group"],
  string
>;
/** Ausdrückliche Positivliste. Die gerundeten kumulierten Anteile ergeben exakt das Verkaufs-Total. */
export function offerDocument(cost: CostResult, detail: OfferView): PublicOffer | null {
  if (cost.total === null || cost.open.length) {
    return null;
  }
  const result: PublicOffer = { detail, total: cost.total, rows: [] };
  if (detail === "total") {
    return result;
  }
  let running = 0,
    allocated = 0;
  const groups = new Map<CostLine["group"], number>();
  for (const line of cost.lines) {
    if (line.cents === null) {
      return null;
    }
    if (!line.quantity) {
      continue;
    }
    running += line.cents;
    const share =
      cost.net === 0 ? 0 : round(BigInt(running) * BigInt(cost.total), BigInt(cost.net));
    const cents = share - allocated;
    allocated = share;
    switch (detail) {
      case "lines":
        result.rows.push({ label: line.label, quantity: line.quantity, unit: line.unit, cents });
        break;
      case "groups":
        groups.set(line.group, (groups.get(line.group) ?? 0) + cents);
        break;
      default:
        return detail satisfies never;
    }
  }
  for (const [group, cents] of groups) {
    result.rows.push({ label: names[group], quantity: null, unit: null, cents });
  }
  return result;
}

export function detailedCost(mode: CostInput["mode"]) {
  switch (mode) {
    case "detail":
      return true;
    case "budget":
      return false;
    default:
      return mode satisfies never;
  }
}
export function validProjectChanges(input: CostInput) {
  return (
    input.prices.every(
      (p) => Boolean(p.reason.trim()) && (p.cents !== null || p.discount !== null),
    ) &&
    input.work.every(
      (a) =>
        Boolean(a.reason.trim()) || (a.minutes === null && a.hourly === null && a.count === null),
    )
  );
}
type OfferBase = { title: string; version: number; total: number };
export function offerSupplement(base: OfferBase | undefined | null, total: number) {
  if (!base) {
    return null;
  }
  return {
    version: base.version,
    title: base.title,
    total: base.total,
    difference: total - base.total,
  };
}
