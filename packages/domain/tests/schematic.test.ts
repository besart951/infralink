import { expect, test } from "vite-plus/test";
import { analyseSchematic } from "../src/schematic-analysis.ts";
import { airflowBalance, emptyEstimate, planIo, planQuestions } from "../src/schematic.ts";

const text = (value: string, x: number, y: number) => ({ value, x, y, size: 0.012 });
const t = (value: string, x: number, y: number) => ({ value, x, y, size: 0.006 });

test("FA-803 T-17 · Zu- und Abluft separat zählen, auch Räume ohne Antrieb", () => {
  const values = [
    { supply: 230, extract: 200 },
    { supply: 30, extract: 30 },
  ];
  expect(airflowBalance(values, 240)).toEqual({
    supply: { total: 260, missing: 0, difference: 20 },
    extract: { total: 230, missing: 0, difference: -10 },
  });
});

test("FA-803 · Bei fehlender Luftmenge ist die Differenz offen, null m³/h ist ein Messwert", () => {
  const result = airflowBalance(
    [
      { supply: 0, extract: null },
      { supply: 10, extract: 5 },
    ],
    10,
  );
  expect(result.supply).toEqual({ total: 10, missing: 0, difference: 0 });
  expect(result.extract).toEqual({ total: 5, missing: 1, difference: null });
  expect(airflowBalance([], 120).supply.difference).toBeNull();
  expect(airflowBalance([{ supply: 22, extract: 17 }], null).extract.difference).toBeNull();
});

test("T-17 FA-803 · Zimmer mit Zu- und Abluft erkennen, nur Regler im L bilden eine Zone", () => {
  const shape = [
    { x: 0.1, y: 0.1 },
    { x: 0.5, y: 0.1 },
    { x: 0.5, y: 0.2 },
    { x: 0.3, y: 0.2 },
    { x: 0.3, y: 0.5 },
    { x: 0.1, y: 0.5 },
  ];
  const result = analyseSchematic([
    {
      texts: [
        text("Raum 01", 0.22, 0.125),
        text("ZUL 115 m³/h", 0.2, 0.15),
        text("ABL 110 m³/h", 0.2, 0.175),
        text("M", 0.2, 0.33),
        text("Stetig", 0.2, 0.35),
        text("M", 0.39, 0.33),
        text("Stetig", 0.39, 0.35),
        text("Lmax=135", 0.77, 0.05),
      ],
      outlines: [shape],
    },
  ]);
  expect(result.pages[0]?.capacity).toBe(135);
  expect(result.rooms).toMatchObject([
    { name: "Raum 01", supply: 115, extract: 110, outline: shape },
  ]);
  expect(result.zones).toHaveLength(1);
  expect(result.positions).toMatchObject([
    { x: 0.2, zoneId: result.zones[0]?.id },
    { x: 0.39, zoneId: null },
  ]);
  expect(result.positions[0]?.estimate).toEqual({ DO: null, AO: null, DI: null, AI: null });
});

test("FA-802 · Legende, Plankopf und technische Werte ausschliessen, Symbole nach Quelle unterscheiden", () => {
  const result = analyseSchematic([
    {
      texts: [
        t("T", 0.09, 0.11),
        t("T", 0.09, 0.11),
        t("p", 0.1, 0.11),
        t("Δ", 0.2, 0.15),
        t("p", 0.204, 0.15),
        t("V P", 0.11, 0.21),
        t("E C", 0.21, 0.3),
        t("M", 0.11, 0.32),
        t("1/0", 0.116, 0.32),
        t("FS", 0.25, 0.44),
        t("Sy m b ol e", 0.87, 0.45),
        t("T", 0.89, 0.52),
        t("M", 0.88, 0.54),
        t("stetig", 0.887, 0.54),
        t("Plan-Nr.", 0.42, 0.9),
        t("FS", 0.49, 0.92),
        t("Δ", 0.12, 0.05),
        t("p", 0.126, 0.05),
        t("ext.", 0.135, 0.05),
        t("s. Schema H/K", 0.39, 0.39),
      ],
      outlines: [
        [
          { x: 0.4, y: 0.89 },
          { x: 0.51, y: 0.89 },
          { x: 0.51, y: 0.94 },
          { x: 0.4, y: 0.94 },
        ],
      ],
    },
  ]);
  expect(result.positions.map((p) => p.source?.symbol)).toEqual([
    "T",
    "p",
    "Δp",
    "VP",
    "EC",
    "M 1/0",
    "FS",
  ]);
  expect(result.positions.find((p) => p.source?.symbol === "VP")?.note).toContain("Signal");
  expect(result.pages[0]?.note).toContain("H/K");
});

test("FA-805 PR-20 · Mehrfachbelegung pro Objekt und doppelt gezeichnetes Gerät einmal zählen", () => {
  const device = {
    id: "g1",
    objects: [
      { type: "BO", hwPoints: { DO: 1, DI: 1 } },
      { type: "MI", hwPoints: { DI: 3 } },
    ],
  } as const;
  const positions = [
    { estimate: { ...emptyEstimate, AO: 0, DI: 1 } },
    { estimate: { ...emptyEstimate, DI: 2 } },
  ];
  const result = planIo(positions, [device, device, null]);
  expect(result).toMatchObject({
    devices: 1,
    objects: 2,
    confirmed: { DO: 1, DI: 4, AO: 0, AI: 0 },
    estimated: { DO: null, DI: 3, AO: 0, AI: null },
    missing: { DO: 2, DI: 0, AO: 1, AI: 2 },
  });
  expect(planIo([], []).estimated).toEqual(emptyEstimate);
});

test("FA-803 FA-805 · Planungsfragen bei abweichenden oder fehlenden Angaben bleiben nachvollziehbar", () => {
  const questions = planQuestions({
    pages: [{ capacity: 420, note: "Anschluss offen" }],
    positions: [],
    zones: [],
    rooms: [{ id: "r", name: "Nebenraum", page: 1, supply: 490, extract: null, outline: [] }],
  });
  expect(questions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ page: 1, message: expect.stringMatching(/Zuluft.*70/) }),
      expect.objectContaining({ page: 1, message: expect.stringMatching(/Abluft.*offen/) }),
      expect.objectContaining({ page: 1, message: "Anschluss offen" }),
    ]),
  );
});

test("FA-802 FA-803 · Doppelte CAD-Rahmen, Seitenrand und Textwiederholungen erzeugen keine doppelten Räume", () => {
  const shape = [
    { x: 0.1, y: 0.1 },
    { x: 0.7, y: 0.1 },
    { x: 0.7, y: 0.7 },
    { x: 0.1, y: 0.7 },
  ];
  const border = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const page = {
    outlines: [border, shape, shape.toReversed()],
    texts: [
      text("Raum 01", 0.2, 0.2),
      text("ZUL: 1 250 m³/h", 0.2, 0.25),
      text("ABL = 0", 0.2, 0.3),
      text("M stetig", 0.25, 0.4),
      text("M stetig", 0.25, 0.4),
      text("V/P", 0.25, 0.6),
      text("Lmax = 1’250", 0.3, 0.04),
      text("Legende", 0.85, 0.14),
      text("T", 0.91, 0.24),
    ],
  };
  const result = analyseSchematic([page]);
  expect(result.rooms).toMatchObject([{ name: "Raum 01", supply: 1250, extract: 0 }]);
  expect(result.rooms[0]?.outline).toEqual(shape);
  expect(result.positions).toHaveLength(2);
  expect(result.zones).toHaveLength(1);
  expect(result.pages[0]?.capacity).toBe(1250);
});

test("FA-803 · Unbezifferte und widersprüchliche Angaben bleiben offen, auch wenn die Einheit oder das Geschoss Ziffern enthält", () => {
  const shape = [
    { x: 0.1, y: 0.1 },
    { x: 0.7, y: 0.1 },
    { x: 0.7, y: 0.7 },
    { x: 0.1, y: 0.7 },
  ];
  const page = {
    outlines: [shape],
    texts: [
      text("Raum 02", 0.2, 0.2),
      text("ZUL — m3/h", 0.2, 0.25),
      text("ABL offen", 0.2, 0.3),
      text("M stetig", 0.24, 0.45),
    ],
  };
  const result = analyseSchematic([
    { ...page, texts: [...page.texts, text("Lmax = offen (2.OG)", 0.9, 0.1)] },
    { ...page, texts: [...page.texts, text("Lmax=420", 0.9, 0.1), text("Lmax=640", 0.9, 0.2)] },
    { ...page, texts: [...page.texts, text("Lmax = -400", 0.9, 0.1)] },
  ]);
  expect(result.rooms).toHaveLength(3);
  expect(result.zones).toHaveLength(3);
  expect(result.pages.map((p) => p.capacity)).toEqual([null, null, null]);
  expect(result.pages[1]?.note).toContain("Lmax");
  expect(result.rooms.every((r) => r.supply === null && r.extract === null)).toBe(true);
});

const frame = (a: number, b: number, c: number, d: number) => [
  { x: a, y: b },
  { x: c, y: b },
  { x: c, y: d },
  { x: a, y: d },
];
test("T-17 FA-802 · Der Blattrahmen ist keine Legende, auch links und ohne Raumtext", () => {
  const texts = [text("Legende", 0.18, 0.1), text("T", 0.2, 0.2), text("FS", 0.51, 0.15)];
  for (const outlines of [[], [frame(0, 0, 1, 1), frame(0.12, 0.05, 0.29, 0.29)]]) {
    const result = analyseSchematic([{ texts, outlines }]);
    expect(result.positions.map((p) => p.source?.symbol)).toEqual(["FS"]);
  }
});

test("FA-803 · Raum mit Regler ohne Mengenbeschriftung bleibt als offene Zeile und Zone erhalten", () => {
  const plan = analyseSchematic([
    {
      texts: [text("Raum 02", 0.25, 0.21), text("M stetig", 0.26, 0.29)],
      outlines: [frame(0.1, 0.1, 0.45, 0.54)],
    },
  ]);
  expect(plan.rooms).toMatchObject([{ name: "Raum 02", supply: null, extract: null }]);
  expect(plan.zones).toHaveLength(1);
  expect(planQuestions(plan).filter((q) => q.message.includes("Raumangabe"))).toHaveLength(2);
  expect(planQuestions(plan).filter((q) => q.zoneId === plan.zones[0]?.id)).toHaveLength(1);
  const sensor = { ...plan.positions[0], id: "sensor", label: "Raumtemperatur" };
  if (!plan.positions[0]) {
    throw new Error("Regler fehlt");
  }
  expect(
    planQuestions({
      ...plan,
      positions: [...plan.positions, { ...plan.positions[0], ...sensor }],
    }).some((q) => q.zoneId),
  ).toBe(false);
});

test("T-17 FA-803 · Zentrale je Luftrichtung lesen, unvollständige und widersprüchliche Werte nicht vereinheitlichen", () => {
  const plan = analyseSchematic(
    [
      ["ZUL Lmax=510", "ABL Lmax = 420"],
      ["Zuluft Lmax: 110"],
      ["ZUL Lmax=100", "ZUL Lmax=120", "Abluft Lmax=80"],
      ["Zu- / Abluft Büro Lmax=3000 (2.OG)"],
    ].map((lines) => ({ texts: lines.map((s, i) => text(s, 0.2, 0.1 + i * 0.1)), outlines: [] })),
  );
  expect(plan.pages.map((h) => h.capacity)).toEqual([
    { supply: 510, extract: 420 },
    { supply: 110, extract: null },
    { supply: null, extract: 80 },
    3000,
  ]);
  expect(plan.pages[2]?.note).toContain("Lmax");
  const b = airflowBalance([{ supply: 500, extract: 500 }], plan.pages[0]?.capacity ?? null);
  expect(b.supply.difference).toBe(-10);
  expect(b.extract.difference).toBe(80);
});

test("FA-803 · Auch ein ausdrücklich beschrifteter Raum ohne Regler und ohne Zahlen macht die Bilanz unvollständig", () => {
  const plan = analyseSchematic([
    {
      outlines: [frame(0, 0, 1, 1), frame(0.1, 0.1, 0.4, 0.5), frame(0.5, 0.1, 0.8, 0.5)],
      texts: [
        text("Raum 01", 0.2, 0.2),
        text("ZUL 100", 0.2, 0.3),
        text("ABL 100", 0.2, 0.4),
        text("Raum 02", 0.6, 0.3),
        text("Lmax=100", 0.5, 0.8),
      ],
    },
  ]);
  expect(plan.rooms).toMatchObject([
    { supply: 100, extract: 100 },
    { name: "Raum 02", supply: null, extract: null },
  ]);
  expect(plan.zones).toHaveLength(0);
  expect(airflowBalance(plan.rooms, 100).extract).toEqual({
    total: 100,
    missing: 1,
    difference: null,
  });
});
