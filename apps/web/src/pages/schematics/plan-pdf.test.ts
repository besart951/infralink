// @vitest-environment node
import { test, expect } from "vite-plus/test";
import { degrees, PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { analyseSchematic } from "@infralink/domain";
import { planVectors } from "./plan-vectors.ts";

test("FA-802 T-17 · echte Vektor-PDF mit gedrehtem Antrieb und vier einzeln gezeichneten Kanten", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 450]);
  const points = [
    [70, 80],
    [420, 80],
    [420, 250],
    [70, 250],
    [70, 80],
  ] as const;
  for (const [i, [x, y]] of points.entries()) {
    const next = points[i + 1];
    if (next) {
      page.drawLine({ start: { x, y }, end: { x: next[0], y: next[1] } });
    }
  }
  for (const [i, line] of ["Raum 05", "ZUL 200 m³/h", "ABL 145 m³/h"].entries()) {
    page.drawText(line, { x: 110, y: 220 - i * 14, size: 10 });
  }
  page.drawText("M", { x: 300, y: 105, size: 8, rotate: degrees(90) });
  page.drawText("Stetig", { x: 300, y: 115, size: 6, rotate: degrees(90) });
  page.drawText("T", { x: 210, y: 340, size: 9 });
  page.drawText("Legende", { x: 495, y: 300, size: 8 });
  page.drawText("T", { x: 505, y: 270, size: 9 });
  const task = getDocument({ data: await doc.save(), useSystemFonts: true });
  try {
    const parsed = await task.promise;
    const drawing = analyseSchematic([await planVectors(await parsed.getPage(1))]);
    expect(drawing.rooms).toMatchObject([{ name: "Raum 05", supply: 200, extract: 145 }]);
    expect(drawing.zones).toHaveLength(1);
    expect(drawing.positions).toHaveLength(2);
    const motor = drawing.positions.find((p) => p.source?.symbol === "M stetig");
    expect(motor?.x).toBeCloseTo(0.495, 2);
    expect(motor?.zoneId).toEqual(drawing.zones[0]?.id);
  } finally {
    await task.destroy();
  }
});

test("FA-801 · Dateifehler bleiben korrigierbar und liefern ein Ergebnis ohne Upload", async () => {
  const { inspectPdf } = await import("./pdf-loader.ts");
  for (const file of [
    new File(["Text"], "Plan.txt"),
    new File(["Text"], "Plan.pdf"),
    new File([], "leer.pdf"),
  ]) {
    expect(await inspectPdf(file)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/PDF/),
    });
  }
});

test("FA-810 · BMK rechts neben Fühler am Textanfang erkennen, Mehrdeutigkeit bleibt offen", async () => {
  const doc = await PDFDocument.create(),
    page = doc.addPage([1000, 455]);
  for (const x of [225, 555, 625]) {
    page.drawText("T", { x, y: 260, size: 17 });
  }
  page.drawText("BMK: T01", { x: 244, y: 276, size: 13 });
  page.drawText("BMK: T02", { x: 570, y: 276, size: 13 });
  const task = getDocument({ data: await doc.save(), useSystemFonts: true });
  try {
    const parsed = await task.promise;
    const result = analyseSchematic([await planVectors(await parsed.getPage(1))]);
    expect(result.positions.map((p) => p.bmk)).toEqual(["T01", "", ""]);
  } finally {
    await task.destroy();
  }
});
