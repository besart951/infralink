import type { PlanPoint, PlanVectors } from "@infralink/domain";
import type { PDFPageProxy, PageViewport } from "pdfjs-dist";
import { OPS, Util } from "pdfjs-dist/legacy/build/pdf.mjs";

function isPath(value: unknown): value is Float32Array {
  return (
    ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === "[object Float32Array]"
  );
}

function transform(first: Array<number>, second: Array<unknown>): Array<number> {
  const result: unknown = Util.transform(first, second);
  if (
    !Array.isArray(result) ||
    result.length !== 6 ||
    !result.every((v: unknown): v is number => typeof v === "number" && Number.isFinite(v))
  ) {
    throw new Error("Ungültige Transformation im Plan.");
  }
  return result;
}

type Segment = readonly [PlanPoint, PlanPoint];

function same(a: PlanPoint, b: PlanPoint) {
  return Math.abs(a.x - b.x) < 0.00005 && Math.abs(a.y - b.y) < 0.00005;
}

/** Zusammengehörige Linien aus CAD-Exporten dürfen als einzelne Striche und gegenläufig vorliegen. */
function contours(lines: Array<Segment>) {
  const outlines: Array<Array<PlanPoint>> = [];
  for (let start = 0; start < lines.length; start++) {
    const first = lines[start];
    if (!first) {
      continue;
    }
    for (const reversed of [false, true]) {
      const origin = first[reversed ? 1 : 0];
      let last = first[reversed ? 0 : 1];
      const points = [origin, last];
      for (let k = start + 1; k < Math.min(start + 64, lines.length); k++) {
        const next = lines[k];
        if (!next) {
          break;
        }
        if (same(last, next[0])) {
          last = next[1];
        } else if (same(last, next[1])) {
          last = next[0];
        } else {
          break;
        }
        if (same(origin, last)) {
          if (
            points.length >= 3 &&
            Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)) > 0.025 &&
            Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)) > 0.015
          ) {
            outlines.push(points);
          }
          start = k;
          break;
        }
        points.push(last);
      }
      if (same(origin, last)) {
        break;
      }
    }
  }
  return outlines;
}

function normal(view: PageViewport, x: number, y: number) {
  return { x: x / view.width, y: y / view.height };
}
function onPage(p: PlanPoint) {
  return p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1;
}

/** Format von PDF.js 6 DrawOPS. Bézier-Kurven bilden keine Raumgrenzen im Linienmodell. */
function segments(
  path: Float32Array,
  transform: ReadonlyArray<number>,
  view: PageViewport,
  output: Array<Segment>,
) {
  let from: PlanPoint | undefined;
  let initial: PlanPoint | undefined;
  for (let i = 0; i < path.length;) {
    const action = path[i++];
    if (action === 4) {
      if (from && initial && !same(initial, from)) {
        output.push([from, initial]);
      }
      from = initial;
      continue;
    }
    if (action === 2 || action === 3) {
      i += action === 2 ? 6 : 4;
      from = undefined;
      initial = undefined;
      continue;
    }
    if (action !== 0 && action !== 1) {
      return;
    }
    const values = [path[i++], path[i++]];
    Util.applyTransform(values, transform);
    const point = normal(view, values[0] ?? Number.NaN, values[1] ?? Number.NaN);
    if (!onPage(point)) {
      initial = undefined;
      from = undefined;
      continue;
    }
    if (action === 0) {
      initial = point;
    }
    if (action === 1 && from && !same(from, point)) {
      output.push([from, point]);
    }
    from = point;
  }
}

async function outlines(page: PDFPageProxy, view: PageViewport) {
  const ops = await page.getOperatorList();
  const stack: Array<Array<number>> = [];
  let matrix: Array<number> = view.transform;
  const lines: Array<Segment> = [];
  for (const [i, op] of ops.fnArray.entries()) {
    const args: unknown = ops.argsArray[i];
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
    }
    if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      matrix = stack.pop() ?? view.transform;
    }
    if (!Array.isArray(args)) {
      continue;
    }
    if (op === OPS.transform) {
      matrix = transform(matrix, args);
    }
    if (op === OPS.paintFormXObjectBegin && Array.isArray(args[0])) {
      matrix = transform(matrix, args[0]);
    }
    if (op !== OPS.constructPath || !Array.isArray(args[1])) {
      continue;
    }
    for (const path of args[1] as Array<unknown>) {
      if (isPath(path)) {
        segments(path, matrix, view, lines);
      }
    }
    if (lines.length > 150_000) {
      throw new Error("Zu viele Linien für die automatische Erkennung.");
    }
  }
  return contours(lines);
}

/** FA-802. Orientierung und Zuschnitt sind dieselben wie beim Rendern im Browser. */
export async function planVectors(page: PDFPageProxy): Promise<PlanVectors> {
  const view = page.getViewport({ scale: 1 });
  const content = await page.getTextContent({ disableNormalization: true });
  if (content.items.length > 20_000) {
    throw new Error("Zu viele Texte für die automatische Erkennung.");
  }
  const texts = content.items.flatMap((item) => {
    if (!("str" in item) || !item.str.trim()) {
      return [];
    }
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0]: Array<number> = transform(
      view.transform,
      item.transform,
    );
    const length = Math.hypot(a, b);
    const size = Math.hypot(c, d) / view.height;
    if (!length || !size) {
      return [];
    }
    const half = (item.width * view.scale) / (2 * length);
    const mid = normal(view, e + half * a + 0.32 * c, f + half * b + 0.32 * d);
    const edge = normal(view, e + 0.32 * c, f + 0.32 * d);
    return onPage(mid) ? [{ ...mid, edge, value: item.str.trim(), size }] : [];
  });
  return { texts, outlines: await outlines(page, view) };
}
