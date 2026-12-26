import type { PlanPoint, Schematic } from "@infralink/domain";
import { refNumber } from "./plan-edit.ts";

type Background = { coverage(x: number, y: number, width: number, height: number): number };

/** Lokale Helligkeits-Summen für die Suche nach freien Stellen. Kein Pixel verlässt den Browser. */
export function inkMap(source: HTMLCanvasElement): Background | undefined {
  if (typeof CanvasRenderingContext2D === "undefined" || !source.width || !source.height) {
    return;
  }
  const scale = Math.min(1, 1200 / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  const width = (canvas.width = Math.max(1, Math.round(source.width * scale)));
  const height = (canvas.height = Math.max(1, Math.round(source.height * scale)));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  ctx.drawImage(source, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const stride = width + 1;
  const totals = new Uint32Array(stride * (height + 1));
  const at = (x: number, y: number) => totals[y * stride + x] ?? 0;
  for (let y = 1; y <= height; y++) {
    let line = 0;
    for (let x = 1; x <= width; x++) {
      const i = ((y - 1) * width + x - 1) * 4;
      line += Math.round(
        ((255 - Math.min(data[i] ?? 255, data[i + 1] ?? 255, data[i + 2] ?? 255)) *
          (data[i + 3] ?? 0)) /
          255,
      );
      totals[y * stride + x] = at(x, y - 1) + line;
    }
  }
  return {
    coverage(x, y, w, h) {
      const left = Math.floor(clamp(x - w / 2) * width),
        right = Math.ceil(clamp(x + w / 2) * width);
      const top = Math.floor(clamp(y - h / 2) * height),
        bottom = Math.ceil(clamp(y + h / 2) * height);
      return (
        (at(right, bottom) - at(left, bottom) - at(right, top) + at(left, top)) /
        (255 * Math.max(1, (right - left) * (bottom - top)))
      );
    },
  };
}

/** Eine Ecke liegt auch bei einem L-förmigen Raum auf dem Umriss. */
export function roomAnchors(rooms: Schematic["rooms"], page: number) {
  return rooms.flatMap((room, i) => {
    const start = room.outline[0];
    if (!start || room.page !== page) {
      return [];
    }
    const point = room.outline.reduce(
      (best, p) => (p.y < best.y || (p.y === best.y && p.x < best.x) ? p : best),
      start,
    );
    return [{ ...point, room, number: refNumber(i) }];
  });
}

/** FA-804, T-19 · Die Nummer steht neben dem Symbol. Die Fundstelle bleibt unverändert.
 * Ein Raster vermeidet überlappende Ziele bei benachbarten Antrieben, auch am Seitenrand. */
export function markerLayout(
  anchors: ReadonlyArray<PlanPoint>,
  width: number,
  height: number,
  diameter: number,
  background?: Background,
): ReadonlyArray<PlanPoint> {
  const cols = Math.max(1, Math.floor(width / (diameter * 1.08)));
  const rows = Math.max(1, Math.floor(height / (diameter * 1.08)));
  const cells = new Set<number>(),
    symbols = new Set<number>();
  const cell = (p: PlanPoint) => ({
    x: Math.min(cols - 1, Math.floor(p.x * cols)),
    y: Math.min(rows - 1, Math.floor(p.y * rows)),
  });
  for (const p of anchors) {
    const { x, y } = cell(p);
    symbols.add(y * cols + x);
  }
  return anchors.map((p) => {
    const { x, y } = cell(p);
    let best = { x, y },
      score = Infinity;
    for (let r = 0; r <= 8; r++) {
      for (let i = Math.max(0, x - r); i <= Math.min(cols - 1, x + r); i++) {
        for (let j = Math.max(0, y - r); j <= Math.min(rows - 1, y + r); j++) {
          if (Math.max(Math.abs(i - x), Math.abs(j - y)) !== r) {
            continue;
          }
          const id = j * cols + i;
          if (cells.has(id)) {
            continue;
          }
          const distance = Math.hypot(i + 0.5 - p.x * cols, j + 0.5 - p.y * rows);
          const occupied =
            background?.coverage(
              (i + 0.5) / cols,
              (j + 0.5) / rows,
              diameter / width,
              diameter / height,
            ) ?? 0;
          const cost =
            distance +
            Math.min(5.5, occupied * 80) +
            (symbols.has(id) ? 3 : 0) +
            (distance < 0.75 ? 1 : 0);
          if (cost < score) {
            best = { x: i, y: j };
            score = cost;
          }
        }
      }
      if (score < r + 0.5) {
        break;
      }
    }
    cells.add(best.y * cols + best.x);
    return { x: (best.x + 0.5) / cols, y: (best.y + 0.5) / rows };
  });
}

export function clientPoint(element: HTMLElement, x: number, y: number): PlanPoint {
  const box = element.getBoundingClientRect();
  return { x: clamp((x - box.left) / box.width), y: clamp((y - box.top) / box.height) };
}
export function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

/** Helle Planfläche unabhängig vom gewählten App-Theme, wie beim Ausdruck. */
const zoneTokens = [
  "--plan-zone-1-light",
  "--plan-zone-2-light",
  "--plan-zone-3-light",
  "--plan-zone-4-light",
  "--plan-zone-5-light",
  "--plan-zone-6-light",
] as const;
export function ink(index: number) {
  return "var(" + (index < 0 ? "--ink-soft-light" : zoneTokens[index % zoneTokens.length]) + ")";
}
