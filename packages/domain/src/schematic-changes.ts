import type { PlanPoint, PlanPosition, PlanRoom, PlanZone, Schematic } from "./schematic.ts";
import { centralFlows, planNumber } from "./schematic.ts";
import { HW_POINTS } from "./values.ts";

type FieldValue =
  | string
  | number
  | PlanPoint
  | PlanPosition["source"]
  | PlanRoom["outline"]
  | undefined;
type Row = PlanRoom | PlanZone | PlanPosition | Schematic["pages"][number];
type Item = PlanRoom | PlanZone | PlanPosition;
const point = ({ x, y }: PlanPoint) => ({ x, y });
function fields(row: Row) {
  if ("capacity" in row) {
    return { ...centralFlows(row.capacity), note: row.note };
  }
  if ("estimate" in row) {
    return {
      page: row.page,
      point: point(row),
      source: row.source,
      label: row.label,
      bmk: row.bmk,
      signal: row.signal,
      communication: row.communication,
      note: row.note,
      zoneId: row.zoneId,
      ...row.estimate,
    };
  }
  if ("outline" in row) {
    return {
      page: row.page,
      name: row.name,
      outline: row.outline,
      supply: row.supply,
      extract: row.extract,
    };
  }
  return { name: row.name, roomId: row.roomId };
}
function indexById<T extends Item>(items: ReadonlyArray<T>) {
  return new Map(items.map((item) => [item.id, item]));
}

/** FA-554/704 · JSON pro Feld unterscheidet unbekannt, leer, entfernt und den Wert 0.
 * Gleiche Zeilen werden bei der Bearbeitung übersprungen. Das PDF gehört nie zum Audit. */
export function planDelta(original: Schematic, next: Schematic) {
  const before: Record<string, string> = {},
    after: Record<string, string> = {};
  const rows = new Set<string>(),
    keys = new Set<string>();
  function compare(prefix: string, a: Row | undefined, b: Row | undefined) {
    if (a === b) {
      return;
    }
    const left: Record<string, FieldValue> = a ? fields(a) : {};
    const right: Record<string, FieldValue> = b ? fields(b) : {};
    for (const field of Object.keys(a ? left : right)) {
      const from = JSON.stringify(left[field]),
        to = JSON.stringify(right[field]);
      if (from === to) {
        continue;
      }
      const key = prefix + ":" + field;
      keys.add(key);
      rows.add(prefix);
      if (from !== undefined) {
        before[key] = from;
      }
      if (to !== undefined) {
        after[key] = to;
      }
    }
  }
  function items(kind: string, old: ReadonlyArray<Item>, updated: ReadonlyArray<Item>) {
    if (old === updated) {
      return;
    }
    const remaining = indexById(old);
    const indices = new Map(old.map((item, i) => [item.id, i]));
    for (const [i, item] of updated.entries()) {
      const from = indices.get(item.id);
      if (from !== undefined && from !== i) {
        const row = kind + ":" + item.id;
        const key = row + ":reference";
        rows.add(row);
        keys.add(key);
        before[key] = JSON.stringify(planNumber(from));
        after[key] = JSON.stringify(planNumber(i));
      }
      compare(kind + ":" + item.id, remaining.get(item.id), item);
      remaining.delete(item.id);
    }
    for (const [id, row] of remaining) {
      compare(kind + ":" + id, row, undefined);
    }
  }
  items("room", original.rooms, next.rooms);
  items("zone", original.zones, next.zones);
  items("position", original.positions, next.positions);
  for (let i = 0; i < Math.max(original.pages.length, next.pages.length); i++) {
    compare("page:" + (i + 1), original.pages[i], next.pages[i]);
  }
  return { rows, keys, before, after };
}
export type PlanChoice = "mine" | "theirs";
type Conflict = {
  readonly key: string;
  readonly mine: string | undefined;
  readonly theirs: string | undefined;
  readonly required: PlanChoice | undefined;
};
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** FA-708 · Beide Stände beziehen sich auf dieselbe gespeicherte Ausgangsversion.
 * Die Zuordnung zum Feldgerät bleibt immer Eigentum des Servers. */
export function mergePlan(
  original: Schematic,
  mine: Schematic,
  theirs: Schematic,
  choices: ReadonlyMap<string, PlanChoice> = new Map(),
  linked: ReadonlySet<string> = new Set(),
) {
  const conflicts: Array<Conflict> = [];
  function pick<T>(key: string, base: T, a: T, b: T, required?: PlanChoice) {
    if (!required) {
      if (same(a, base) || same(a, b)) {
        return b;
      }
      if (same(b, base)) {
        return a;
      }
    }
    conflicts.push({ key, mine: JSON.stringify(a), theirs: JSON.stringify(b), required });
    return (required ?? choices.get(key)) === "mine" ? a : b;
  }
  function mergeItems<T extends Item>(
    kind: string,
    old: ReadonlyArray<T>,
    local: ReadonlyArray<T>,
    current: ReadonlyArray<T>,
    combine: (prefix: string, o: T, a: T, b: T) => T,
    protectedIds: ReadonlySet<string>,
  ) {
    const prior = indexById(old),
      pending = indexById(local),
      latest = indexById(current);
    const result: Array<T> = [];
    for (const id of new Set([...latest.keys(), ...pending.keys()])) {
      const key = kind + ":" + id;
      const o = prior.get(id),
        a = pending.get(id),
        b = latest.get(id);
      if (o && a && b) {
        result.push(combine(key + ":", o, a, b));
        continue;
      }
      // Eine neue Zuordnung darf beim Entfernen der Zielzeile nicht verwaisen.
      const required =
        o && protectedIds.has(id) && (!a || !b) ? (a ? "mine" : "theirs") : undefined;
      const chosen = pick(key, o, a, b, required);
      if (chosen) {
        // Eine entfernte Fundstelle kann nur als manuelle Position neu erfasst werden.
        result.push(o && !b && "source" in chosen ? { ...chosen, source: null } : chosen);
      }
    }
    return result;
  }
  const pages = theirs.pages.map((page, i) => {
    const o = original.pages[i],
      a = mine.pages[i];
    if (!o || !a) {
      return page;
    }
    const base = centralFlows(o.capacity),
      local = centralFlows(a.capacity),
      current = centralFlows(page.capacity);
    const key = "page:" + (i + 1) + ":";
    const supply = pick(key + "supply", base.supply, local.supply, current.supply);
    const extract = pick(key + "extract", base.extract, local.extract, current.extract);
    return {
      note: pick(key + "note", o.note, a.note, page.note),
      capacity: supply === extract ? supply : { supply, extract },
    };
  });
  const positions = mergeItems(
    "position",
    original.positions,
    mine.positions,
    theirs.positions,
    (key, o, a, b) => {
      const estimate = { ...b.estimate };
      for (const hw of HW_POINTS) {
        estimate[hw] = pick(key + hw, o.estimate[hw], a.estimate[hw], b.estimate[hw]);
      }
      return {
        ...b,
        ...pick(key + "point", point(o), point(a), point(b)),
        estimate,
        bmk: pick(key + "bmk", o.bmk, a.bmk, b.bmk),
        label: pick(key + "label", o.label, a.label, b.label),
        zoneId: pick(key + "zoneId", o.zoneId, a.zoneId, b.zoneId),
        signal: pick(key + "signal", o.signal, a.signal, b.signal),
        communication: pick(
          key + "communication",
          o.communication,
          a.communication,
          b.communication,
        ),
        note: pick(key + "note", o.note, a.note, b.note),
      };
    },
    linked,
  );
  const zones = mergeItems(
    "zone",
    original.zones,
    mine.zones,
    theirs.zones,
    (key, o, a, b) => ({
      ...b,
      name: pick(key + "name", o.name, a.name, b.name),
      roomId: pick(key + "roomId", o.roomId, a.roomId, b.roomId),
    }),
    new Set(positions.flatMap((p) => (p.zoneId ? [p.zoneId] : []))),
  );
  const rooms = mergeItems(
    "room",
    original.rooms,
    mine.rooms,
    theirs.rooms,
    (key, o, a, b) => ({
      ...b,
      name: pick(key + "name", o.name, a.name, b.name),
      outline: pick(key + "outline", o.outline, a.outline, b.outline),
      supply: pick(key + "supply", o.supply, a.supply, b.supply),
      extract: pick(key + "extract", o.extract, a.extract, b.extract),
    }),
    new Set(zones.flatMap((z) => (z.roomId ? [z.roomId] : []))),
  );
  return { drawing: { pages, positions, rooms, zones }, conflicts };
}

/** Lesbare Zeilenbezüge des jeweiligen Standes für Historie und Konfliktansicht. */
export function planRowLabels(drawing: Schematic, rows: ReadonlySet<string>) {
  const labels: Record<string, string> = {};
  const targets = new Set<string>();
  for (const [i] of drawing.pages.entries()) {
    const key = "page:" + (i + 1);
    if (rows.has(key)) {
      labels[key] = "Seite " + (i + 1);
    }
  }
  for (const [i, p] of drawing.positions.entries()) {
    const key = "position:" + p.id;
    if (rows.has(key)) {
      if (p.zoneId) {
        targets.add("zone:" + p.zoneId);
      }
      labels[key] = "Position " + planNumber(i) + " · " + (p.bmk || p.label);
    }
  }
  for (const z of drawing.zones) {
    if (z.roomId && rows.has("zone:" + z.id)) {
      targets.add("room:" + z.roomId);
    }
  }
  for (const [i, r] of drawing.rooms.entries()) {
    const key = "room:" + r.id;
    if (rows.has(key) || targets.has(key)) {
      labels[key] = "Planraum " + planNumber(i) + " · " + r.name;
    }
  }
  for (const [i, z] of drawing.zones.entries()) {
    const key = "zone:" + z.id;
    if (rows.has(key) || targets.has(key)) {
      labels[key] = "Regelzone " + planNumber(i) + " · " + z.name;
    }
  }
  return labels;
}
