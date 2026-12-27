// @vitest-environment node
import { expectNormalExcelStyle } from "../../test/excel.ts";
import { degrees, PDFDocument } from "pdf-lib";
import readXlsxFile from "read-excel-file/node";
import { expect, test } from "vite-plus/test";
import type { LinkedDevice, PlanData } from "../../api/plan-queries.ts";
import { planWorkbook } from "./plan-workbook.ts";
import { annotatePdf } from "./plan-print.ts";

const device: LinkedDevice = {
  id: "ventil",
  name: "B015_228_2111_BAA_R03Vtl14",
  version: 1,
  controllerId: "c",
  controllerLetter: "B",
  controllerDescription: "Lüftung",
  buildingGroup: 228,
  plantId: "anlage",
  plantCode: 2111,
  plantName: "Büro",
  systemPart: "R03",
  roomNumber: "1-146",
  bmk: "V13",
  templatePattern: "AaaVtlNN",
  templateVersion: 2,
  projectTemplateId: null,
  objects: [
    {
      id: "objekt",
      type: "MI",
      address: 1,
      objectName: "B015_228_2111_BAA_R03Vtl14_MI01",
      description: "Betriebswahl",
      unit: null,
      origin: "template",
      bmk: null,
      hwPoints: { AO: 0, AI: 0, DI: 3, DO: 0 },
    },
  ],
};
const position = {
  id: "mark",
  page: 1,
  x: 0.3,
  y: 0.4,
  label: "Motor",
  zoneId: "zone",
  signal: "",
  communication: "",
  note: "Bus prüfen",
  source: null,
  bmk: "=1+1",
  estimate: { AO: 0, DO: null, DI: 1, AI: null },
};
const plan: PlanData = {
  revision: {
    status: "active",
    seriesId: "series",
    number: "N1",
    title: "Lüftung",
    trade: "",
    index: "A",
    updatedAt: "2026-12-20T00:00:00Z",
  },
  initialDrawing: null,
  cases: [],
  id: "plan",
  fileName: "Lüftung.pdf",
  version: 7,
  canEdit: true,
  canReadHistory: true,
  drawing: {
    pages: [{ capacity: { supply: 300, extract: 290 }, note: "" }],
    positions: [
      position,
      { ...position, x: 0.4, id: "wiederholung" },
      { ...position, x: 0.2, id: "offen" },
    ],
    rooms: [
      {
        id: "raum",
        page: 1,
        name: "Raum 01",
        supply: 375,
        extract: 375,
        outline: [
          { x: 0.1, y: 0.1 },
          { x: 0.5, y: 0.1 },
          { x: 0.5, y: 0.5 },
        ],
      },
    ],
    zones: [{ id: "zone", name: "Nord", roomId: "raum" }],
  },
  links: [
    {
      positionId: "mark",
      device,
      kind: "create",
      confirmedBy: "Prüfer",
      confirmedAt: "2026-12-26T10:00:00.000Z",
    },
    {
      positionId: "wiederholung",
      device,
      kind: "link",
      confirmedBy: null,
      confirmedAt: "2026-12-26T11:00:00.000Z",
    },
  ],
};

test("T-19 FA-807 · Arbeitsmappe wieder öffnen, Plan-BMK als Text und tatsächliche Objekte einmal zählen", async () => {
  const blob = await planWorkbook(plan);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expectNormalExcelStyle(bytes);
  const book = await readXlsxFile(bytes.buffer);
  const tab = (name: string) => book.find((s) => s.sheet === name)?.data ?? [];
  expect(tab("Positionen")).toHaveLength(4);
  expect(tab("Positionen")[1]).toContain("=1+1");
  expect(tab("Positionen")[3]).toContain("Vorschlag");
  expect(tab("Anlagen")).toHaveLength(2);
  expect(tab("Regelzonen")[1]).toContain("Nord");
  expect(tab("Räume")[1]).toContain("Raum 01");
  expect(tab("Feldgeräte")).toHaveLength(2);
  expect(tab("Datenpunkte")).toHaveLength(2);
  expect(tab("Datenpunkte")[1]).toContain(device.objects[0]?.objectName);
  expect(tab("I-O")).toContainEqual(["Bestätigt", 0, 0, 3, 0]);
  expect(tab("I-O")).toContainEqual(["Offene Schätzwerte", 3, 0, 0, 3]);
  expect(JSON.stringify(tab("Klärfälle"))).toContain("+75");
  expect(JSON.stringify(tab("Klärfälle"))).toContain("+85");
});

test("T-19 · Gedrehte Seite als Vektorplan mit passender Legende exportieren und erneut öffnen", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 600]);
  page.setRotation(degrees(90));
  page.setCropBox(5, 10, 390, 580);
  page.drawText("Lueftung", { x: 30, y: 520 });
  const bytes = await annotatePdf(await pdf.save(), plan);
  const result = await PDFDocument.load(bytes);
  expect(result.getPage(0).getSize()).toEqual({ width: 580, height: 390 });
  expect(result.getPageCount()).toBe(3);
  expect(result.getTitle()).toContain("Stand 7");
});

test("FA-807 FA-812 · Klärfall aus der Vorgängerrevision erscheint in Excel und in der PDF-Legende", async () => {
  const sample: PlanData = {
    ...plan,
    cases: [
      {
        origin: "vorgaenger",
        previousId: "old-1",
        label: "M05",
        action: "defer",
        note: "",
        targetId: null,
      },
    ],
  };
  const book = await readXlsxFile(await (await planWorkbook(sample)).arrayBuffer());
  const cases = JSON.stringify(book.find((s) => s.sheet === "Klärfälle")?.data);
  expect(cases).toContain("M05");
  expect(cases).toContain("old-1");
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  const exported = await PDFDocument.load(await annotatePdf(await pdf.save(), sample));
  expect(exported.getPageCount()).toBe(4);
  expect(exported.getTitle()).toContain("Rev. A");
});

test("FA-813 T-21 · Historische Ausgabe und Vergleich verwenden gespeicherte Daten, nie den heutigen Namen", async () => {
  const archive: PlanData = {
    ...plan,
    revision: { ...plan.revision, status: "archived" },
    currentLinks: plan.links.map((l) => ({
      ...l,
      device: { ...device, name: "NEUER NAME", version: 5 },
    })),
  };
  const bytes = await (await planWorkbook(archive)).arrayBuffer();
  const book = await readXlsxFile(bytes);
  const all = JSON.stringify(book);
  expect(all).toContain("Archiviert");
  expect(all).toContain(device.name);
  expect(all).not.toContain("NEUER NAME");
  const binding = book.find((s) => s.sheet === "Fundstellen");
  expect(binding?.data).toHaveLength(3);
  expect(binding?.data[1]).toContain(device.templateVersion);
  expect(binding?.data[1]).toContain(device.name);
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  const output = await annotatePdf(await pdf.save(), archive);
  expect((await PDFDocument.load(output)).getTitle()).toContain("Archiviert");
});
