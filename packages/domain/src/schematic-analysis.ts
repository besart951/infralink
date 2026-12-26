import type { PlanPoint, PlanPosition, PlanRoom, PlanZone, Schematic } from "./schematic.ts";
import { emptyEstimate, outlineArea, PLAN_LIMITS } from "./schematic.ts";

type PlanText = PlanPoint & {
  readonly value: string;
  readonly edge?: PlanPoint;
  readonly size: number;
};
export type PlanVectors = {
  readonly texts: ReadonlyArray<PlanText>;
  readonly outlines: ReadonlyArray<ReadonlyArray<PlanPoint>>;
};

/** Schnitt mit einem Strahl statt Rechtecktest, damit z. B. Innenwinkel eines L frei bleiben. */
function inside(point: PlanPoint, polygon: ReadonlyArray<PlanPoint>) {
  let previous = polygon.at(-1);
  let contained = false;
  for (const p of polygon) {
    if (
      previous &&
      previous.y > point.y !== p.y > point.y &&
      point.x < previous.x + ((p.x - previous.x) * (point.y - previous.y)) / (p.y - previous.y)
    ) {
      contained = !contained;
    }
    previous = p;
  }
  return contained;
}

const flowPrefix = /^(?:ZUL|ABL)(?=\s|[:=\d]|$)/i;

/** Nur die Zahl direkt nach dem Mengenbezeichner lesen. Eine Einheit oder Etage ist keine Menge. */
function quantity(value: string) {
  const amount =
    /^\s*[:=]?\s*(\d{1,3}(?:['’ \u00a0\u202f]\d{3})+|\d+)([,.]\d+)?(?=\s|m|$|\()/i.exec(value);
  if (!amount?.[1]) {
    return null;
  }
  const result = Number(amount[1].replaceAll(/['’\s]/g, "") + (amount[2] ?? "").replace(",", "."));
  return Number.isFinite(result) && result <= PLAN_LIMITS.airflow ? result : null;
}

const unique = (set: Set<number | null>) =>
  set.size === 1 ? (set.values().next().value ?? null) : null;
function centralCapacity(labels: ReadonlyArray<PlanText>) {
  const supply = new Set<number | null>(),
    extract = new Set<number | null>();
  for (const t of labels) {
    const parts = t.value.split(/\bLmax\s*[:=]/i);
    for (let i = 1; i < parts.length; i++) {
      const context = parts[i - 1] ?? "";
      const value = quantity(parts[i] ?? "");
      const incoming = /\b(?:ZUL(?:uft)?\b|Zu\s*-)/i.test(context);
      const outgoing = /\b(?:ABL(?:uft)?\b|Ab\s*-)/i.test(context);
      if (incoming || !outgoing) {
        supply.add(value);
      }
      if (outgoing || !incoming) {
        extract.add(value);
      }
    }
  }
  const a = unique(supply),
    b = unique(extract);
  return {
    capacity: a === b ? a : { supply: a, extract: b },
    ambiguous: supply.size > 1 || extract.size > 1,
  };
}

function planRooms(vectors: PlanVectors, page: number): Array<PlanRoom> {
  const rooms = new Map<PlanText, PlanRoom>();
  const flows = vectors.texts.filter((t) => flowPrefix.test(t.value) && !/\bLmax\b/i.test(t.value));
  const drives = vectors.texts.filter(
    (t) => /^M(?:stetig)?$/i.test(compact(t)) && identify(t, vectors.texts) === "M stetig",
  );
  const names = vectors.texts.filter(
    (t) => /^(?:\d+[.\d]*\s+\S|Raum\s+\S)/i.test(t.value) && t.value.length <= 200,
  );
  for (const outline of vectors.outlines) {
    const area = outlineArea(outline);
    if (!area || outline.length > PLAN_LIMITS.outline) {
      continue;
    }
    const hits = names.filter((t) => inside(t, outline));
    const name = hits.length === 1 ? hits[0] : undefined;
    if (!name) {
      continue;
    }
    const matches = flows.filter((t) => inside(t, outline));
    // Ein ausdrücklich bezeichneter Planraum zählt auch ohne Regler und Mengen.
    // Der äussere Blattrahmen allein reicht dafür nicht aus.
    const explicitRoom = /^Raum\s+\S/i.test(name.value) && area < 0.8;
    if (
      (!matches.length && !explicitRoom && !drives.some((d) => inside(d, outline))) ||
      matches.length > 2
    ) {
      continue;
    }
    const supply = matches.filter((t) => /^ZUL/i.test(t.value));
    const extract = matches.filter((t) => /^ABL/i.test(t.value));
    if (supply.length > 1 || extract.length > 1) {
      continue;
    }
    // CAD kann denselben Raum doppelt oder in einem grösseren äusseren Rahmen zeichnen.
    const previous = rooms.get(name);
    if (previous && outlineArea(previous.outline) <= area) {
      continue;
    }
    rooms.set(name, {
      id: previous?.id ?? "room-" + page + "-" + rooms.size,
      page,
      name: name.value,
      outline,
      supply: quantity(supply[0]?.value.slice(3) ?? ""),
      extract: quantity(extract[0]?.value.slice(3) ?? ""),
    });
  }
  return [...rooms.values()];
}

function nearby(anchor: PlanText, candidate: PlanText) {
  return (
    Math.hypot(anchor.x - candidate.x, anchor.y - candidate.y) <
    Math.max(anchor.size, candidate.size) * 2.5 + Number.EPSILON
  );
}

const compact = (item: PlanText) => item.value.replaceAll(/\s/g, "");
function drawingContent(vectors: PlanVectors) {
  const headings = vectors.texts.filter((t) =>
    /^(?:legende|symbole|zeichenerklärung|plankopf|plan-?nr\.?|planbezeichnung|projekt:)/i.test(
      compact(t),
    ),
  );
  const excluded = vectors.outlines.filter(
    (poly) =>
      // Ein Blattrahmen umfasst auch Anlage und Legende und ist kein Legendenfeld.
      outlineArea(poly) < 0.5 &&
      headings.some((t) => inside(t, poly)) &&
      !vectors.texts.some((t) => flowPrefix.test(t.value) && inside(t, poly)),
  );
  return vectors.texts.filter(
    (t) =>
      !excluded.some((poly) => inside(t, poly)) &&
      !headings.some((h) => {
        // In CAD stehen die Legendenzeilen oft ausserhalb des separaten Kopfrahmens.
        if (!/^(?:legende|symbole|zeichenerklärung)/i.test(compact(h))) {
          return false;
        }
        const margin = h.size * 4;
        return (
          (t.x >= h.x - margin &&
            t.x <= h.x + Math.max(0.1, h.size * 12) &&
            t.y > h.y &&
            (h.x > 0.6 || t.y - h.y <= h.size * 32)) ||
          (h.x > 0.75 && t.x >= h.x - margin && t.y > h.y) ||
          (h.y > 0.75 && t.y >= h.y - h.size && t.x > h.x - margin)
        );
      }),
  );
}
const symbols = new Map([
  ["T", "Kanaltemperaturfühler"],
  ["p", "Kanaldruckfühler"],
  ["Δp", "Differenzdruckwächter"],
  ["VP", "V/P-Sensor mit Anzeige"],
  ["EC", "EC-Ventilator"],
  ["FS", "Frostschutzthermostat"],
  ["M stetig", "Volumenstromregler"],
  ["M 1/0", "Klappenantrieb Auf/Zu"],
  ["M", "Motor"],
]);
function identify(mark: PlanText, labels: ReadonlyArray<PlanText>) {
  const value = compact(mark);
  const has = (re: RegExp) => labels.some((l) => re.test(compact(l)) && nearby(mark, l));
  if (/^Mstetig$/i.test(value)) {
    return "M stetig";
  }
  if (value === "M1/0") {
    return "M 1/0";
  }
  if (value === "M") {
    if (has(/^stetig$/i)) {
      return "M stetig";
    }
    return has(/^1\/0$/) ? "M 1/0" : "M";
  }
  if (value === "p" && has(/^Δ$/)) {
    return null;
  }
  if (value === "Δ") {
    return has(/^p$/) && !has(/^ext\.?$/i) ? "Δp" : null;
  }
  if (value === "V/P") {
    return "VP";
  }
  return value;
}

/** FA-809 · Bewusst editierbare Vorschläge, nie eine Anlagenummer ableiten. */
export function planHeader(fileName: string, vectors?: PlanVectors) {
  const rows = vectors?.texts.map((t) => t.value.trim()) ?? [];
  const stem = fileName.replace(/\.pdf$/i, "");
  function single(pattern: RegExp) {
    const values = new Set(rows.map((row) => pattern.exec(row)?.[1]?.trim()).filter(Boolean));
    return values.size === 1 ? (values.values().next().value ?? "") : "";
  }
  const number =
    single(/^(?:plan[\s-]?(?:nr\.?|nummer)|schema)[ :#=]+([\w./-]+)$/i) ||
    single(/^(\d{3,5}\.\d{2})$/) ||
    stem.match(/\b(\d{3,5}\.\d{2})\b/)?.[1] ||
    "";
  const index =
    single(/^(?:rev(?:ision)?\.?|index)[ :=]+([\w.-]+)$/i) ||
    stem.match(/(?:^|[\s_-])(?:rev(?:ision)?\.?|index)[ _-]*([a-z0-9]+)$/i)?.[1] ||
    "";
  const title = single(/^(?:titel|planbezeichnung|plantitel)[ :=]+(.+)$/i) || stem;
  const trade =
    single(/^(?:gewerk|fachgebiet)[ :=]+(.+)$/i) ||
    single(/^(Lüftung|Heizung|Kälte|Elektro|Sanitär)$/i) ||
    /\b(Lüftung|Heizung|Kälte|Elektro|Sanitär)\b/i.exec(stem)?.[1] ||
    "";
  return {
    number: number.slice(0, 80),
    title: title.slice(0, 200),
    trade: trade.slice(0, 80),
    index: index.slice(0, 40),
  };
}

// Abstand zur gesamten Textzeile, auch bei gedrehten oder langen BMK.
function labelDistance(p: PlanPoint, t: PlanText) {
  const dx = t.x - (t.edge?.x ?? t.x),
    dy = t.y - (t.edge?.y ?? t.y);
  const norm = dx * dx + dy * dy;
  const fraction = norm
    ? Math.min(1, Math.max(-1, ((p.x - t.x) * dx + (p.y - t.y) * dy) / norm))
    : 0;
  return Math.hypot(p.x - t.x - fraction * dx, p.y - t.y - fraction * dy);
}
function readTags(labels: ReadonlyArray<PlanText>, positions: Array<PlanPosition>, start: number) {
  const tags = new Map<number, string>();
  for (const item of labels) {
    const tag = /^BMK\s*[:=]\s*(\S{1,160})$/i.exec(item.value)?.[1];
    if (!tag) {
      continue;
    }
    const candidates = positions
      .slice(start)
      .flatMap((p, i) =>
        labelDistance(p, item) <= Math.min(0.04, item.size * 4) ? [start + i] : [],
      );
    const hit = candidates[0];
    if (hit !== undefined && candidates.length === 1) {
      tags.set(hit, tags.has(hit) ? "" : tag);
    }
  }
  for (const [i, bmk] of tags) {
    const p = positions[i];
    if (p) {
      positions[i] = { ...p, bmk };
    }
  }
}

/** FA-802/803. Die Auswertung erzeugt ausschliesslich Vorschläge, keine Geräte oder Raumnummern. */
export function analyseSchematic(pages: ReadonlyArray<PlanVectors>): Schematic {
  const rooms: Array<PlanRoom> = [];
  const zones: Array<PlanZone> = [];
  const positions: Array<PlanPosition> = [];
  const headers = pages.map((vectors, index) => {
    const page = index + 1;
    const labels = drawingContent(vectors);
    const areas = planRooms({ ...vectors, texts: labels }, page);
    rooms.push(...areas);
    const start = positions.length;
    const seen = new Set<string>();
    for (const mark of labels) {
      const symbol = identify(mark, labels);
      if (!symbol) {
        continue;
      }
      const label = symbols.get(symbol);
      if (!label) {
        continue;
      }
      const key = [symbol, mark.x.toFixed(5), mark.y.toFixed(5)].join(":");
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const containing = symbol === "M stetig" ? areas.filter((r) => inside(mark, r.outline)) : [];
      const room = containing.length === 1 ? containing[0] : undefined;
      let zone = room ? zones.find((z) => z.roomId === room.id) : undefined;
      if (room && !zone) {
        zone = { id: "zone-" + zones.length, name: room.name, roomId: room.id };
        zones.push(zone);
      }
      const { x, y } = mark;
      positions.push({
        id: "pos-" + positions.length,
        page,
        x,
        y,
        label,
        source: { x, y, symbol },
        bmk: "",
        signal: "",
        communication: "",
        note:
          symbol === "VP"
            ? "Signal und Schnittstelle klären"
            : symbol === "M"
              ? "Antriebsart klären"
              : "",
        zoneId: zone?.id ?? null,
        estimate: emptyEstimate,
      });
    }
    readTags(labels, positions, start);
    const references = labels.filter((t) => /\bSchema\s+\S/i.test(t.value));
    const { capacity, ambiguous } = centralCapacity(labels);
    const note = [
      references.length
        ? "Querverweis prüfen · " + [...new Set(references.map((t) => t.value))].join(", ")
        : "",
      ambiguous ? "Mehrere Lmax-Angaben auf einer Seite. Zentralwert klären." : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      capacity,
      note: note.length > 2000 ? "Mehrere Planverweise. Original prüfen." : note,
    };
  });
  return { pages: headers, rooms, zones, positions };
}
