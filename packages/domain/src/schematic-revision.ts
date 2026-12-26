import { HW_POINTS } from "./values.ts";
import type {
  PlanAirflow,
  PlanRoom,
  PlanZone,
  PlanPoint,
  PlanPosition,
  Schematic,
} from "./schematic.ts";
const normalized = (s: string) => s.trim().toUpperCase();
const keyOf = (p: PlanPosition) => normalized(p.bmk);
function areaNames(d: Schematic) {
  const rooms = new Map(d.rooms.map((r) => [r.id, normalized(r.name)]));
  return new Map(
    d.zones.map((z) => [z.id, (z.roomId && rooms.get(z.roomId)) || normalized(z.name)]),
  );
}
function byTag(d: Schematic) {
  const tags = new Map<string, Array<PlanPosition>>();
  for (const p of d.positions) {
    const tag = keyOf(p);
    if (!tag) {
      continue;
    }
    const group = tags.get(tag);
    if (group) {
      group.push(p);
    } else {
      tags.set(tag, [p]);
    }
  }
  return tags;
}
const sameType = (a: PlanPosition, b: PlanPosition) =>
  normalized(a.label) === normalized(b.label) &&
  (!a.source || !b.source || normalized(a.source.symbol) === normalized(b.source.symbol));

/** FA-810 · Nur eindeutige Kennzeichen gleicher Art gestatten eine Vorauswahl. */
export function compareRevisions(
  previous: Schematic,
  next: Schematic,
  devices?: {
    previous: ReadonlyMap<string, string | null>;
    next: ReadonlyMap<string, string | null>;
  },
) {
  const old = byTag(previous),
    current = byTag(next);
  const a = areaNames(previous),
    b = areaNames(next);
  return previous.positions.map((p) => {
    const tag = keyOf(p),
      same = current.get(tag) ?? [];
    const room = p.zoneId ? a.get(p.zoneId) : undefined;
    const hit = same[0];
    const inconsistent =
      devices &&
      hit &&
      devices.previous.has(p.id) &&
      devices.next.has(hit.id) &&
      (!devices.previous.get(p.id) || devices.previous.get(p.id) !== devices.next.get(hit.id));
    if (
      !inconsistent &&
      hit &&
      sameType(p, hit) &&
      same.length === 1 &&
      old.get(tag)?.length === 1
    ) {
      const changed =
        p.x !== hit.x ||
        p.y !== hit.y ||
        p.page !== hit.page ||
        p.bmk !== hit.bmk ||
        p.note !== hit.note ||
        p.communication !== hit.communication ||
        p.signal !== hit.signal ||
        room !== (hit.zoneId ? b.get(hit.zoneId) : undefined) ||
        HW_POINTS.some((k) => p.estimate[k] !== hit.estimate[k]);
      return {
        previousId: p.id,
        state: changed ? ("changed" as const) : ("same" as const),
        selected: hit.id,
        suggestions: [hit.id],
      };
    }
    const suggestions = same.length
      ? same.map((c) => c.id)
      : next.positions
          .flatMap((c) => {
            if ((tag && keyOf(c)) || !sameType(p, c)) {
              return [];
            }
            const distance = Math.hypot(c.x - p.x, c.y - p.y);
            const shared = room && c.zoneId && room === b.get(c.zoneId);
            if (!shared && (c.page !== p.page || distance > 0.1)) {
              return [];
            }
            return [{ id: c.id, rank: distance + (shared ? 0 : 2) }];
          })
          .sort((l, r) => l.rank - r.rank)
          .slice(0, 8)
          .map((c) => c.id);
    return {
      previousId: p.id,
      state: same.length
        ? ("ambiguous" as const)
        : suggestions.length
          ? ("candidate" as const)
          : ("missing" as const),
      selected: null,
      suggestions,
    };
  });
}

import { ok, err } from "./result.ts";
export type RevisionDecision =
  | {
      readonly previousId: string;
      readonly action: "match";
      readonly targetId: string;
      readonly corrections: boolean;
      readonly link: boolean;
    }
  | { readonly previousId: string; readonly action: "defer" | "remove" };

import { centralFlows, planNumber } from "./schematic.ts";
export type RevisionChoice = {
  readonly key: string;
  readonly select: "prior" | "revision" | "custom";
  readonly value?: string;
};
export type RevisionField = {
  key: string;
  label: string;
  original: string | undefined;
  prior: string;
  revision: string;
  conflict: boolean;
  incoming?: string | undefined;
  invalid?: boolean;
  preselected?: boolean;
  custom: "text" | "number" | null;
};
const value = (v: unknown) => (typeof v === "string" ? v : v === null ? "" : JSON.stringify(v));
const copy = (added: boolean) =>
  added ? "Als eigenen Bereich ergänzen" : "Im neuen Stand weglassen";
const location = (pos: PlanPosition) => ({ x: pos.x, y: pos.y });
const parseNumber = (raw: string) =>
  !raw ? null : /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(",", ".")) : undefined;
const parseText = (raw: string) => raw;
function sourceFields(source: Schematic | null) {
  const fields = new Map<string, string>();
  function add(
    prefix: string,
    row:
      | PlanRoom
      | PlanZone
      | (PlanAirflow & { note: string })
      | (PlanPosition & { point: PlanPoint }),
  ) {
    for (const [key, entry] of Object.entries(row)) {
      fields.set(prefix + key, value(entry));
    }
  }
  if (source) {
    source.pages.forEach((p, i) =>
      add("page:" + (i + 1) + ":", { ...centralFlows(p.capacity), note: p.note }),
    );
    for (const r of source.rooms) {
      add("room:" + r.id + ":", r);
    }
    for (const z of source.zones) {
      add("zone:" + z.id + ":", z);
    }
    for (const p of source.positions) {
      add("position:" + p.id + ":", { ...p, ...p.estimate, point: location(p) });
    }
  }
  return fields;
}
function fieldReview(choices: ReadonlyArray<RevisionChoice>, incoming: Schematic | null) {
  const originals = sourceFields(incoming);
  const fields: Array<RevisionField> = [];
  const selected = new Map(choices.map((c) => [c.key, c]));
  let unresolved = 0;

  function pick<T>(
    key: string,
    label: string,
    base: T | undefined,
    prior: T,
    revision: T,
    parse: ((s: string) => T | undefined) | null,
    display: (v: T) => string = value,
  ): T {
    if (value(base) === value(prior) || value(prior) === value(revision)) {
      return revision;
    }
    const source = originals.get(key);
    const revised = source !== undefined && source !== value(revision);
    const conflict = value(base) !== value(revision) || revised;
    const choice = selected.get(key);
    const own =
      choice?.select === "custom" && choice.value !== undefined
        ? parse?.(choice.value.trim())
        : undefined;
    const invalid = choice?.select === "custom" && own === undefined;
    const preselected = key.startsWith("position:") && !conflict;
    fields.push({
      key,
      label,
      original: base === undefined ? undefined : display(base),
      prior: display(prior),
      revision: display(revision),
      incoming: revised ? source : undefined,
      conflict,
      invalid,
      preselected,
      custom: parse === parseNumber ? "number" : parse ? "text" : null,
    });
    if (invalid || (!choice && !preselected)) {
      unresolved++;
      return revision;
    }
    if (own !== undefined) {
      return own;
    }
    return choice?.select === "revision" ? revision : prior;
  }
  return { fields, pick, remaining: () => unresolved };
}

type Area = { id: string; name: string };
function pairAreas<T extends Area>(
  source: ReadonlyArray<T> | undefined,
  previous: ReadonlyArray<T>,
  next: ReadonlyArray<T>,
  key: (area: T) => string,
) {
  const bySource = new Map(source?.map((r) => [r.id, r]));
  const from = new Map(previous.map((r) => [r.id, bySource.get(r.id)]));
  function unique(rows: ReadonlyArray<T>, get: (r: T) => string) {
    const index = new Map<string, T | null>();
    for (const item of rows) {
      const k = get(item);
      if (k) {
        index.set(k, index.has(k) ? null : item);
      }
    }
    return index;
  }
  const old = unique(previous, (r) => key(from.get(r.id) ?? r));
  const targets = unique(next, key);
  const ids = new Map<string, string>();
  for (const [k, a] of old) {
    const row = targets.get(k);
    if (row && a) {
      ids.set(a.id, row.id);
    }
  }
  return { from, ids };
}
function freshId(prefix: string, rows: ReadonlyArray<Area>) {
  const used = new Set(rows.map((r) => r.id));
  let i = rows.length;
  while (used.has(prefix + i)) {
    i++;
  }
  return prefix + i;
}
function areasForRevision(
  source: Schematic | null,
  previous: Schematic,
  next: Schematic,
  pick: ReturnType<typeof fieldReview>["pick"],
) {
  const rooms = [...next.rooms],
    zones = [...next.zones];
  const roomPairs = pairAreas(
    source?.rooms,
    previous.rooms,
    rooms,
    (r) => r.page + ":" + normalized(r.name),
  );

  for (const a of previous.rooms) {
    const old = roomPairs.from.get(a.id),
      target = roomPairs.ids.get(a.id);
    const i = target ? rooms.findIndex((r) => r.id === target) : -1,
      r = rooms[i];
    const label = "Raum " + a.name + " · ";
    if (!r) {
      if (
        pick<boolean>(
          "priorRoom:" + a.id,
          label + "kein eindeutiges Ziel",
          undefined,
          true,
          false,
          null,
          copy,
        )
      ) {
        const id = freshId("copy-r-", rooms);
        roomPairs.ids.set(a.id, id);
        rooms.push(a.page > next.pages.length ? { ...a, id, page: 1, outline: [] } : { ...a, id });
      }
      continue;
    }
    const key = "room:" + r.id + ":";
    rooms[i] = {
      ...r,
      name: pick(key + "name", label + "Name", old?.name, a.name, r.name, parseText),
      supply: pick(key + "supply", label + "Zuluft", old?.supply, a.supply, r.supply, parseNumber),
      extract: pick(
        key + "extract",
        label + "Abluft",
        old?.extract,
        a.extract,
        r.extract,
        parseNumber,
      ),
      outline: pick(key + "outline", label + "Umriss", old?.outline, a.outline, r.outline, null),
    };
  }
  const zonePairs = pairAreas(source?.zones, previous.zones, zones, (z) => normalized(z.name));
  const roomId = (id: string | null) => (id === null ? null : roomPairs.ids.get(id));
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? "Ohne Raum";
  for (const a of previous.zones) {
    const o = zonePairs.from.get(a.id),
      target = zonePairs.ids.get(a.id);
    const i = target ? zones.findIndex((z) => z.id === target) : -1,
      z = zones[i];
    const title = "Regelzone " + a.name + " · ";
    if (!z) {
      if (
        pick<boolean>(
          "priorZone:" + a.id,
          title + "kein eindeutiges Ziel",
          undefined,
          true,
          false,
          null,
          copy,
        )
      ) {
        const id = freshId("copy-z-", zones);
        zonePairs.ids.set(a.id, id);
        zones.push({ ...a, id, roomId: roomId(a.roomId) ?? null });
      }
      continue;
    }
    const key = "zone:" + z.id + ":";
    zones[i] = {
      ...z,
      name: pick(key + "name", title + "Name", o?.name, a.name, z.name, parseText),
      roomId: pick(
        key + "roomId",
        title + "Planraum",
        o ? roomId(o.roomId) : undefined,
        roomId(a.roomId) ?? null,
        z.roomId,
        null,
        roomName,
      ),
    };
  }
  return { rooms, zones, zoneIds: zonePairs.ids };
}
export function reconcileRevision(
  source: Schematic | null,
  previous: Schematic,
  next: Schematic,
  decisions: ReadonlyArray<RevisionDecision>,
  choices: ReadonlyArray<RevisionChoice> = [],
  incoming: Schematic | null = next,
) {
  const pending = new Set(previous.positions.map((p) => p.id));
  const targets = new Set(next.positions.map((p) => p.id));
  for (const d of decisions) {
    if (!pending.delete(d.previousId) || (d.action === "match" && !targets.delete(d.targetId))) {
      return err("Die Zuordnungen sind nicht eindeutig.");
    }
  }
  if (pending.size) {
    return err("Bitte alle Altpositionen zuordnen oder bewusst zurückstellen.");
  }
  const { pick, fields, remaining } = fieldReview(choices, incoming);
  const pages = next.pages.map((page, i) => {
    const a = previous.pages[i],
      o = source?.pages[i];
    if (!a) {
      return page;
    }
    const base = o ? centralFlows(o.capacity) : undefined,
      oldFlow = centralFlows(a.capacity),
      fresh = centralFlows(page.capacity);
    const label = "Seite " + (i + 1) + " · ",
      key = "page:" + (i + 1) + ":";
    return {
      note: pick(key + "note", label + "Bemerkung", o?.note, a.note, page.note, parseText),
      capacity: {
        supply: pick(
          key + "supply",
          label + "Zuluft",
          base?.supply,
          oldFlow.supply,
          fresh.supply,
          parseNumber,
        ),
        extract: pick(
          key + "extract",
          label + "Abluft",
          base?.extract,
          oldFlow.extract,
          fresh.extract,
          parseNumber,
        ),
      },
    };
  });
  const { rooms, zones, zoneIds } = areasForRevision(source, previous, next, pick);
  const zoneId = (id: string | null) => (id === null ? null : zoneIds.get(id));
  const zoneName = (id: string | null) => zones.find((z) => z.id === id)?.name ?? "Ohne Zone";
  const transfers = new Map(
    decisions.flatMap((d) =>
      d.action === "match" && d.corrections ? [[d.targetId, d.previousId] as const] : [],
    ),
  );
  const original = new Map(source?.positions.map((p) => [p.id, p]));
  const old = new Map(previous.positions.map((p) => [p.id, p]));
  const positions = next.positions.map((p, i) => {
    const id = transfers.get(p.id),
      a = id ? old.get(id) : undefined;
    if (!a) {
      return p;
    }
    const o = original.get(a.id);
    const label = "Position " + planNumber(i) + " · ",
      key = "position:" + p.id + ":";
    const text = (name: "bmk" | "note" | "label" | "communication" | "signal", title: string) =>
      pick(key + name, label + title, o?.[name], a[name], p[name], parseText);
    const estimate = { ...p.estimate };
    for (const k of HW_POINTS) {
      estimate[k] = pick(
        key + k,
        label + k,
        o?.estimate[k],
        a.estimate[k],
        p.estimate[k],
        parseNumber,
      );
    }
    const assigned = pick(
      key + "zoneId",
      label + "Regelzone",
      o ? zoneId(o.zoneId) : undefined,
      zoneId(a.zoneId) ?? null,
      p.zoneId,
      null,
      zoneName,
    );

    const point =
      a.page === p.page
        ? pick(
            key + "point",
            label + "Markierung",
            o ? location(o) : undefined,
            location(a),
            location(p),
            null,
          )
        : location(p);
    return {
      ...p,
      ...point,
      zoneId: assigned,
      bmk: text("bmk", "Plan-BMK"),
      label: text("label", "Bezeichnung"),
      note: text("note", "Anmerkung"),
      signal: text("signal", "Signalart"),
      communication: text("communication", "Kommunikation"),
      estimate,
    };
  });
  const drawing = { pages, rooms, zones, positions };
  return ok({ drawing, fields, unresolved: remaining() });
}
