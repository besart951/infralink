import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import type { PlanData } from "../../api/plan-queries.ts";
import type { inkMap } from "./annotations.ts";
import { markerLayout, roomAnchors } from "./annotations.ts";
import { flowLabel, positionStatus, refNumber, roomZone, zoneIndex } from "./plan-edit.ts";

const dark = rgb(0.09, 0.14, 0.21);
const muted = rgb(0.3, 0.37, 0.44);
const white = rgb(1, 1, 1);
const colors = [
  rgb(0.03, 0.35, 0.52),
  rgb(0.42, 0.13, 0.66),
  rgb(0.02, 0.37, 0.27),
  rgb(0.57, 0.25, 0.05),
  rgb(0.52, 0.1, 0.3),
  rgb(0.07, 0.37, 0.35),
];
const color = (i: number) => colors[i % colors.length] ?? dark;

async function background(doc: PDFDocument, source: PDFPage) {
  const { x, y, width, height } = source.getCropBox();
  const rotation = ((source.getRotation().angle % 360) + 360) % 360;
  const page = doc.addPage(rotation % 180 === 0 ? [width, height] : [height, width]);
  if (source.node.Contents()) {
    const embedded = await doc.embedPage(source, {
      left: x,
      bottom: y,
      right: x + width,
      top: y + height,
    });
    page.drawPage(embedded, {
      x: rotation === 180 || rotation === 270 ? page.getWidth() : 0,
      y: rotation === 90 || rotation === 180 ? page.getHeight() : 0,
      rotate: degrees(-rotation),
    });
  }
  return page;
}

function markers(
  page: PDFPage,
  n: number,
  plan: PlanData,
  font: PDFFont,
  mask: ReturnType<typeof inkMap>,
) {
  const { drawing: d } = plan;
  const { width, height } = page.getSize();
  for (const room of d.rooms) {
    if (room.page !== n || !room.outline.length) {
      continue;
    }
    const shade = color(roomZone(d, room.id));
    const path =
      room.outline.map((p, i) => (i ? "L" : "M") + p.x * width + " " + p.y * height).join(" ") +
      " Z";
    page.drawSvgPath(path, {
      x: 0,
      y: height,
      borderWidth: 1,
      borderColor: shade,
      borderOpacity: 0.85,
      color: shade,
      opacity: 0.06,
    });
  }
  const list = d.positions.flatMap((p, i) => (p.page === n ? [{ ...p, index: i }] : []));
  const diameter = Math.max(11, Math.min(16, Math.min(width, height) / 45));
  const rooms = roomAnchors(d.rooms, n);
  const labels = markerLayout([...list, ...rooms], width, height, diameter + 1, mask);
  for (const [i, p] of rooms.entries()) {
    const tag = labels[list.length + i];
    if (!tag) {
      continue;
    }
    const shade = color(roomZone(d, p.room.id));
    const center = { x: tag.x * width, y: (1 - tag.y) * height };
    page.drawLine({
      start: { x: p.x * width, y: (1 - p.y) * height },
      end: center,
      thickness: 0.65,
      color: shade,
    });
    page.drawRectangle({
      x: center.x - diameter / 2,
      y: center.y - diameter / 2,
      width: diameter,
      height: diameter,
      color: white,
      borderColor: shade,
      borderWidth: 1.2,
    });
    const size = Math.min(diameter * 0.5, (diameter * 0.8) / font.widthOfTextAtSize(p.number, 1));
    page.drawText(p.number, {
      x: center.x - font.widthOfTextAtSize(p.number, size) / 2,
      y: center.y - size * 0.35,
      font,
      size,
      color: shade,
    });
  }
  for (const [i, p] of list.entries()) {
    const tag = labels[i];
    if (!tag) {
      continue;
    }
    const shade = color(zoneIndex(d, p.zoneId));
    const anchor = { x: p.x * width, y: (1 - p.y) * height };
    const center = { x: tag.x * width, y: (1 - tag.y) * height };
    page.drawLine({ start: anchor, end: center, thickness: 0.65, color: shade });
    page.drawCircle({ ...anchor, size: 2.4, borderWidth: 0.7, borderColor: shade });
    page.drawCircle({
      ...center,
      size: diameter / 2,
      color: white,
      borderColor: shade,
      borderWidth: 0.9,
    });
    const label = refNumber(p.index);
    const size = Math.min(diameter * 0.5, (diameter * 0.8) / font.widthOfTextAtSize(label, 1));
    const textWidth = font.widthOfTextAtSize(label, size);
    page.drawText(label, {
      x: center.x - textWidth / 2,
      y: center.y - size * 0.35,
      font,
      size,
      color: shade,
    });
  }
}

const safe = (value: string) =>
  value
    .replaceAll("Δ", "Delta ")
    .replaceAll("₂", "2")
    .replaceAll("→", "->")
    .replaceAll(/[–—]/gu, "-")
    .replaceAll("’", "'")
    .replaceAll(/[^ -~\u00a0-\u00ff]/gu, " ");
function fit(value: string, font: PDFFont, size: number, width: number) {
  let s = safe(value);
  if (font.widthOfTextAtSize(s, size) <= width) {
    return s;
  }
  s = s.slice(0, Math.max(1, Math.floor(width / (size * 0.2))));
  while (s.length > 1 && font.widthOfTextAtSize(s + "...", size) > width) {
    s = s.slice(0, -1);
  }
  return s + "...";
}

import { caseState, revisionState } from "./plan-review.ts";
function caseLegend(doc: PDFDocument, plan: PlanData, font: PDFFont, bold: PDFFont) {
  for (let start = 0; start < plan.cases.length; start += 11) {
    const page = doc.addPage([842, 595]);
    const line = (text: string, y: number, heading = false) =>
      page.drawText(fit(text, heading ? bold : font, heading ? 11 : 9, 780), {
        x: 30,
        y,
        font: heading ? bold : font,
        size: heading ? 11 : 9,
        color: dark,
      });
    line(
      "InfraLink    /    Klärfälle    /    Rev. " +
        plan.revision.index +
        "    /    Stand " +
        plan.version,
      552,
      true,
    );
    for (const [i, c] of plan.cases.slice(start, start + 11).entries()) {
      const pos = plan.drawing.positions.findIndex((p) => p.id === c.targetId);
      line(
        [c.label, caseState[c.action], pos < 0 ? "" : "Ziel " + refNumber(pos), c.note]
          .filter(Boolean)
          .join("   /   "),
        515 - 44 * i,
        true,
      );
      line("Ursprung " + c.origin + "   /   Position " + c.previousId, 498 - 44 * i);
    }
  }
}
function legend(doc: PDFDocument, plan: PlanData, regular: PDFFont, bold: PDFFont) {
  const { drawing: d } = plan;
  const devices = new Map(plan.links.map((l) => [l.positionId, l.device]));
  const rows = 22;
  const deviceSheets = Math.ceil(d.positions.length / rows);
  const count = Math.max(1, deviceSheets + Math.ceil(d.rooms.length / rows));
  for (let i = 0; i < count; i++) {
    const isRoom = i >= deviceSheets && d.rooms.length > 0;
    const page = doc.addPage([842, 595]);
    const text = (
      value: string,
      x: number,
      y: number,
      width: number,
      size = 9,
      font = regular,
      shade = dark,
    ) => {
      page.drawText(fit(value, font, size, width), { x, y, size, font, color: shade });
    };
    text(
      "InfraLink    /    " +
        revisionState[plan.revision.status] +
        "    /    Rev. " +
        plan.revision.index,
      30,
      562,
      340,
      11,
      bold,
      colors[0],
    );
    text(
      "Stand " + plan.version + "     |     Legende " + (i + 1) + " / " + count,
      650,
      562,
      165,
      10,
      bold,
    );
    text((isRoom ? "Planräume  /  " : "Positionen  /  ") + plan.fileName, 30, 533, 776, 17, bold);
    page.drawRectangle({ x: 30, y: 498, width: 782, height: 21, color: dark });
    const columns = isRoom
      ? ([
          ["Nr.", 38],
          ["Seite", 73],
          ["Planraum", 112],
          ["Zuluft m³/h", 370],
          ["Abluft m³/h", 467],
          ["Regelzonen", 567],
        ] as const)
      : ([
          ["Nr.", 38],
          ["Seite", 73],
          ["Plan-BMK", 112],
          ["Funktion", 230],
          ["Regelzone", 418],
          ["Feldgerät / Stand", 581],
        ] as const);
    for (const [value, x] of columns) {
      text(value, x, 505, 220, 9, bold, white);
    }
    if (isRoom) {
      const start = (i - deviceSheets) * rows;
      for (const [j, r] of d.rooms.slice(start, start + rows).entries()) {
        const y = 482 - j * 20;
        const shade = color(roomZone(d, r.id));
        if (j % 2 === 0) {
          page.drawRectangle({
            x: 30,
            y: y - 5,
            width: 782,
            height: 20,
            color: rgb(0.95, 0.97, 0.98),
          });
        }
        text(refNumber(start + j), 38, y, 31, 9, bold, shade);
        text(String(r.page), 73, y, 32);
        text(r.name, 112, y, 250);
        text(flowLabel(r.supply), 370, y, 92);
        text(flowLabel(r.extract), 467, y, 92);
        const zones = d.zones.flatMap((z, index) =>
          z.roomId === r.id ? [refNumber(index) + " · " + z.name] : [],
        );
        text(zones.join(" / ") || "Ohne Zone", 567, y, 239, 9, regular, shade);
      }
      text(
        "Eckige Nummern markieren Planräume. Die Luftmengen zeigen den aktuellen Planungsstand, auch bei abweichender Originalbeschriftung.",
        30,
        26,
        780,
        9,
        regular,
        muted,
      );
      continue;
    }
    for (const [j, p] of d.positions.slice(i * rows, (i + 1) * rows).entries()) {
      const y = 482 - j * 20;
      const device = devices.get(p.id);
      const zone = zoneIndex(d, p.zoneId);
      if (j % 2 === 0) {
        page.drawRectangle({
          x: 30,
          y: y - 5,
          width: 782,
          height: 20,
          color: rgb(0.95, 0.97, 0.98),
        });
      }
      text(refNumber(i * rows + j), 38, y, 31, 9, bold, color(zone));
      text(String(p.page), 73, y, 32);
      text(p.bmk || "–", 112, y, 110);
      text(p.label, 230, y, 178);
      text(
        zone < 0 ? "Ohne Zone" : refNumber(zone) + " · " + (d.zones[zone]?.name ?? ""),
        418,
        y,
        156,
        9,
        regular,
        color(zone),
      );
      text(device?.name ?? positionStatus(device), 581, y, 225, 8, regular, device ? dark : muted);
    }
    text(
      "Runde Nummern markieren Positionen, eckige Nummern Planräume. Vorläufige Angaben sind keine Freigabe für B5 oder EDE.",
      30,
      26,
      780,
      9,
      regular,
      muted,
    );
  }
}

/** FA-807 · Sichtbaren Ausschnitt und Drehung auf die neue Seite abbilden. Das Original bleibt unverändert. */
export async function annotatePdf(
  bytes: Uint8Array,
  plan: PlanData,
  backgroundFor?: (n: number) => Promise<ReturnType<typeof inkMap>>,
) {
  const original = await PDFDocument.load(bytes, { updateMetadata: false });
  const doc = await PDFDocument.create();
  doc.setTitle(
    plan.fileName +
      " · Rev. " +
      plan.revision.index +
      " · " +
      revisionState[plan.revision.status] +
      " · Stand " +
      plan.version,
  );
  doc.setCreator("InfraLink");
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const [index, source] of original.getPages().entries()) {
    const target = await background(doc, source);
    markers(target, index + 1, plan, bold, await backgroundFor?.(index + 1));
  }
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  legend(doc, plan, regular, bold);
  caseLegend(doc, plan, regular, bold);
  return doc.save();
}
