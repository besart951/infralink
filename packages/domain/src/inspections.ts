import type { HandoverSheet } from "./handover.ts";
export const INSPECTION_KINDS = ["device", "point", "connection", "channel", "function"] as const;
export type InspectionKind = (typeof INSPECTION_KINDS)[number];
export const inspectionKinds = {
  device: "Feldgerät",
  point: "BACnet",
  connection: "Anschluss",
  channel: "Modulkanal",
  function: "Funktionsprüfung",
} as const satisfies Record<InspectionKind, string>;
export const INSPECTION_OUTCOMES = ["passed", "failed", "blocked"] as const;
export type InspectionOutcome = (typeof INSPECTION_OUTCOMES)[number];
const comments = { passed: false, failed: true, blocked: true } satisfies Record<
  InspectionOutcome,
  boolean
>;
export function requiresInspectionNote(outcome: InspectionOutcome) {
  return comments[outcome];
}
export const inspectionStates = {
  open: "Ungeprüft",
  passed: "Bestanden",
  failed: "Nicht bestanden",
  blocked: "Blockiert",
} as const satisfies Record<InspectionOutcome | "open", string>;
export type InspectionAnswer = {
  key: string;
  outcome: InspectionOutcome;
  note: string;
  photoId: string | null;
};
export type InspectionEntry = InspectionAnswer & {
  version: number;
  author: string;
  by: string;
  at: string;
};
export type InspectionItem = {
  key: string;
  kind: InspectionKind;
  label: string;
  detail: string;
  expected: string | null;
  quantity: number;
};
export type InspectionFilter = {
  q?: string;
  kind?: InspectionKind | undefined;
  state?: InspectionOutcome | "open" | undefined;
  offset?: number;
  file?: boolean;
};
type Line = HandoverSheet["rows"][number];

/** FA-821 · Nur benannte Spalten des unveränderlichen Übergabestands verwenden. */
function sourceItems(sheets: ReadonlyArray<HandoverSheet>) {
  const items: Array<InspectionItem> = [];
  function visit(
    name: string,
    kind: InspectionKind,
    columns: Array<string>,
    accept?: (row: Line, get: (field: string) => Line["values"][number] | undefined) => boolean,
  ) {
    const sheet = sheets.find((s) => s.name === name);
    if (!sheet) {
      return;
    }
    const index = new Map(sheet.columns.map((field, i) => [field, i]));
    const results = new Map(
      sheet.rows
        .filter((r) => r.id.split("/")[1] === "e")
        .map((r) => [r.id, r.values[index.get("Wert") ?? -1]]),
    );
    for (const row of sheet.rows) {
      const get = (field: string) => row.values[index.get(field) ?? -1];
      if (accept && !accept(row, get)) {
        continue;
      }
      const detail = columns
        .flatMap((field) => (index.has(field) ? [field + " " + (get(field) ?? "Offen")] : []))
        .join(" · ");
      const expected =
        kind === "function" ? String(results.get(row.id.replace("/a/", "/e/")) ?? "Offen") : null;
      items.push({
        kind,
        key: kind + "/" + row.id,
        label: row.label,
        detail,
        expected,
        quantity: 1,
      });
    }
  }
  visit("Feldgeräte", "device", ["Anlage", "Raum-Nr.", "BMK", "Montageort", "Zusatztext"]);
  visit("BACnet", "point", ["Feldgerät", "Description", "Instanznummer", "Einheit", "Messbereich"]);
  visit("I-O", "connection", ["Stand", "Steckplatz", "Modul", "Kanal", "Klemme", "Anschluss"]);
  visit(
    "Kanäle",
    "channel",
    ["Typ", "Modul", "Stand", "Klemme", "Anschluss"],
    (_, get) => get("Stand") !== "Belegt",
  );
  visit("Funktionen", "function", ["Wert"], (row) => row.id.split("/")[1] === "a");
  return items;
}

export const INSPECTION_PAGE = 30;
type Run = { item: InspectionItem; prefix: string; first: number; end: number };
function interval(item: InspectionItem): Run | null {
  if (item.kind !== "connection") {
    return null;
  }
  const match = /^(.+\/)(\d+)-(\d+)$/.exec(item.key);
  if (!match?.[1]) {
    return null;
  }
  return { item, prefix: match[1], first: Number(match[2]), end: Number(match[3]) };
}
/** Eine Suche nach «DI · 17» trifft einzelne Nummern, auch in einer komprimierten B5-Folge.
 * Alle Folgen teilen sich die Nummerntreffer. Nur eine sichtbare Seite braucht vollständige Zeilen. */
function ordinalFilter(query: string) {
  const suffix = /(\d+)$/.exec(query)?.[1] ?? "";
  const head = query.slice(0, query.length - suffix.length);
  const hits: Array<number> = [];
  let checked = 0;
  function before(n: number) {
    let lo = 0,
      hi = hits.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((hits[mid] ?? 0) < n) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
  return (run: Run, stem: string) => {
    if (!suffix || !stem.toLowerCase().endsWith(head)) {
      return null;
    }
    for (let i = checked + 1; i <= run.end; i++) {
      const digits = String(i);
      if (head ? digits.startsWith(suffix) : digits.includes(suffix)) {
        hits.push(i);
      }
    }
    checked = Math.max(checked, run.end);
    const start = before(run.first);
    return { count: before(run.end + 1) - start, number: (i: number) => hits[start + i] };
  };
}
function stemOf(item: InspectionItem) {
  return item.label.slice(0, item.label.lastIndexOf(" · ") + 3);
}
function portion({ item, prefix }: Run, first: number, last: number): InspectionItem {
  const stem = stemOf(item);
  return {
    ...item,
    key: prefix + first,
    label: stem + first + (first === last ? "" : "–" + last),
    quantity: last - first + 1,
  };
}
type Inspected = InspectionItem & { latest: InspectionEntry | null };

/** T-28 · Offene Folgen bleiben kompakt. Nur für die Anzeige wird eine Seite einzeln erzeugt. */
export function inspectionPlan(sheets: ReadonlyArray<HandoverSheet>) {
  const all = sourceItems(sheets);
  const singles = new Map<string, InspectionItem>();
  const series = new Map<string, Array<Run>>();
  for (const item of all) {
    const range = interval(item);
    if (range) {
      const runs = series.get(range.prefix) ?? [];
      runs.push(range);
      series.set(range.prefix, runs);
    } else {
      singles.set(item.key, item);
    }
  }
  function find(key: string) {
    const one = singles.get(key);
    if (one) {
      return one;
    }
    const match = /^(.+\/)([1-9]\d*)$/.exec(key);
    if (!match?.[1]) {
      return null;
    }
    const n = Number(match[2]);
    const run = series.get(match[1])?.find((r) => r.first <= n && n <= r.end);
    return run ? portion(run, n, n) : null;
  }
  function page(entries: ReadonlyArray<InspectionEntry>, filter: InspectionFilter = {}) {
    const match = filter.q?.trim().toLowerCase() ?? "";
    const ordinals = ordinalFilter(match);
    const historical = new Set<string>();
    const last = new Map<string, InspectionEntry>();
    for (const entry of entries) {
      if (
        match &&
        [entry.note, entry.photoId].some((text) => text?.toLowerCase().includes(match))
      ) {
        historical.add(entry.key);
      }
      if ((last.get(entry.key)?.version ?? 0) < entry.version) {
        last.set(entry.key, entry);
      }
    }
    const visited = new Map<string, Array<number>>();
    for (const key of last.keys()) {
      if (singles.has(key)) {
        continue;
      }
      const prefix = key.slice(0, key.lastIndexOf("/") + 1);
      const numbers = visited.get(prefix) ?? [];
      numbers.push(Number(key.slice(prefix.length)));
      visited.set(prefix, numbers);
    }
    for (const numbers of visited.values()) {
      numbers.sort((a, b) => a - b);
    }
    const offset = filter.file ? 0 : (filter.offset ?? 0);
    const rows: Array<Inspected> = [];
    const counts = { passed: 0, failed: 0, blocked: 0, open: 0 };
    let total = 0;
    function include(item: InspectionItem, unseen?: Run) {
      const latest = last.get(item.key) ?? null;
      const state = latest?.outcome ?? "open";
      counts[state] += item.quantity;
      if (filter.state && filter.state !== state) {
        return;
      }
      if (filter.kind && filter.kind !== item.kind) {
        return;
      }
      const stem = unseen ? stemOf(item) : item.label;
      const relevant =
        !match ||
        historical.has(item.key) ||
        [stem, item.detail, item.expected].some((v) => v?.toLowerCase().includes(match));
      const ordinal = !relevant && unseen ? ordinals(unseen, stem) : null;
      if (!relevant && !ordinal?.count) {
        return;
      }
      const start = total;
      total += ordinal?.count ?? item.quantity;
      if (filter.file) {
        rows.push({ ...item, latest });
        return;
      }
      if (total <= offset || start >= offset + INSPECTION_PAGE) {
        return;
      }
      if (!unseen) {
        rows.push({ ...item, latest });
        return;
      }
      for (let i = Math.max(start, offset); i < Math.min(total, offset + INSPECTION_PAGE); i++) {
        const n = ordinal?.number(i - start) ?? unseen.first + i - start;
        rows.push({ ...portion(unseen, n, n), latest: null });
      }
    }
    for (const item of all) {
      const run = interval(item);
      if (!run) {
        include(item);
        continue;
      }
      let from = run.first;
      const gap = (end: number) => {
        if (end >= from) {
          include(portion(run, from, end), { ...run, first: from, end });
        }
      };
      for (const n of visited.get(run.prefix) ?? []) {
        if (n < from) {
          continue;
        }
        if (n > run.end) {
          break;
        }
        gap(n - 1);
        include(portion(run, n, n));
        from = n + 1;
      }
      gap(run.end);
    }
    return { rows, total, counts };
  }
  return { item: find, page };
}
