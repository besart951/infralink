import { describe, expect, it } from "vite-plus/test";
import { handoverIo, handoverAlarm, compareHandover } from "../src/index.ts";
import type { IoNeed, IoModule } from "../src/index.ts";

const needs: Array<IoNeed> = [
  { id: "bo", name: "Pumpe_BO01", description: "Freigabe", counts: { DO: 1, DI: 1, AO: 0, AI: 0 } },
  {
    id: "mi",
    name: "Pumpe_MI01",
    description: "Betriebswahl",
    counts: { DO: 0, DI: 3, AO: 0, AI: 0 },
  },
];
const modules: Array<IoModule> = [
  {
    id: "module",
    slot: "A1",
    label: "Modul 1",
    channels: [
      {
        id: "ch1",
        code: "I01",
        terminal: "X1.1",
        kind: "DI",
        connection: "Rückmeldung",
        target: { objectId: "bo", kind: "DI", ordinal: 1 },
        reserve: false,
      },
      {
        id: "ch2",
        code: "I02",
        terminal: "X1.2",
        kind: "DI",
        connection: "Betriebswahl",
        target: { objectId: "mi", kind: "DI", ordinal: 3 },
        reserve: false,
      },
      {
        id: "ch3",
        code: "I03",
        terminal: "X1.3",
        kind: "DI",
        connection: "",
        target: null,
        reserve: true,
      },
    ],
  },
];
describe("T-25 · FA-818 · SPS-Übergabe", () => {
  it("behält aus AP–AS fünf einzelne Anschlüsse und keine ungültige Belegung", () => {
    const data = handoverIo(needs, modules, ["mi/DI/3"]);
    expect(data.points.rows.map((r) => r.values.slice(0, 3))).toEqual([
      ["Pumpe_BO01", "DO", 1],
      ["Pumpe_BO01", "DI", 1],
      ["Pumpe_MI01", "DI", 1],
      ["Pumpe_MI01", "DI", 2],
      ["Pumpe_MI01", "DI", 3],
    ]);
    expect(data.points.rows[1]?.values).toContain("X1.1");
    expect(data.points.rows[4]?.values).not.toContain("X1.2");
    expect(data.missing).toHaveLength(4);
    expect(data.channels.rows[1]?.values).toContain("Ungültig");
    expect(data.channels.rows[2]?.values).toContain("Reserve");
  });
  it("begrenzt lange offene Folgen verlustfrei, bestätigte Klemmen bleiben einzeln", () => {
    const large = {
      id: "bo",
      name: "Pumpe_BO01",
      description: "Reserve",
      counts: { DI: 32_767, DO: 0, AI: 0, AO: 0 },
    };
    const group = handoverIo([large], modules, []);
    expect(group.points.rows.map((r) => r.values.slice(2, 4))).toEqual([
      [1, 1],
      ["2–32767", 32_766],
    ]);
    expect(group.points.rows[0]?.values).toContain("X1.1");
  });
  it("gibt explizite AN-Grenzen und offene Bereiche getrennt aus, ohne aus BA oder der Adresse zu raten", () => {
    const input = {
      type: "AI",
      address: 1,
      notificationClass: 7,
      alarmDefinition: "Low_Limit=0 °C;High_Limit=23,5 °C",
      unit: "°C",
      size: "KVS 50",
    } as const;
    expect(handoverAlarm(input)).toEqual({
      low: 0,
      high: 23.5,
      unit: "°C",
      conflict: false,
      measurementRange: null,
      notification: 7,
    });
    expect(handoverAlarm({ ...input, type: "NC", address: 8, notificationClass: null })).toEqual({
      low: null,
      high: null,
      measurementRange: null,
      notification: 8,
      unit: "°C",
      conflict: false,
    });
  });
  it("vergleicht gleiche Punktidentitäten auch bei geänderter Reihenfolge und zeigt Ersetzungen", () => {
    const before = handoverIo(needs, modules, []).points;
    const after = handoverIo([...needs].reverse(), modules, []).points;
    expect(compareHandover([before], [after]).rows).toHaveLength(0);
    const stale = handoverIo(needs, modules, ["mi/DI/3"]).points;
    expect(compareHandover([before], [stale]).rows.some((r) => r.values.includes("X1.2"))).toBe(
      true,
    );
    const replacement = {
      ...after,
      rows: after.rows.map((row, i) => (i === 0 ? { ...row, id: "new" } : row)),
    };
    expect(
      compareHandover([before], [replacement])
        .rows.map((r) => r.values[0])
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(["Entfernt", "Hinzugefügt"]);
  });
});

it("FA-818 · veraltete Verknüpfungen bleiben als Klärung beim richtigen Prüfschritt sichtbar", async () => {
  const { handoverFunctions, applyFunctionBlock } = await import("../src/index.ts");
  const block = {
    id: "block",
    version: 1,
    familyId: "fam",
    definition: {
      name: "Pumpe",
      parameters: [],
      text: "Anlauf",
      source: "Vorgabe",
      checks: [{ id: "ab", action: "Freigabe", expected: "Lauf" }],
      references: [{ id: "r", label: "Meldung", point: true }],
    },
  };
  const item = applyFunctionBlock(block, "item");
  const point = { id: "p", name: "Pumpe_BO01", version: 1 };
  item.references = [
    { id: "r", target: { deviceId: "d", deviceName: "Pumpe", deviceVersion: 1, point } },
  ];
  const devices = [{ id: "d", name: "Pumpe", version: 1, points: [{ ...point, version: 2 }] }];
  const { sheet, open } = handoverFunctions([item], [block], devices);
  expect(open).toHaveLength(1);
  expect(sheet.rows.filter((r) => r.values.includes("Bezug prüfen"))).toHaveLength(1);
  expect(sheet.rows.some((r) => r.values.includes("Freigabe"))).toBe(true);
  expect(sheet.rows.some((r) => r.values.includes("Lauf"))).toBe(true);
  expect(
    handoverFunctions([item], [block], [{ id: "d", name: "Pumpe", version: 1, points: [point] }])
      .open,
  ).toHaveLength(0);
});

it("FA-818 · Widerspruch zwischen AN und Objekteinheit lässt beide Grenzen zur Klärung offen", () => {
  const row = {
    type: "AI",
    address: 1,
    notificationClass: 7,
    unit: "Pa",
    alarmDefinition: "High_Limit=20 °C",
  } as const;
  expect(handoverAlarm(row)).toMatchObject({ low: null, high: null, unit: null, conflict: true });
  expect(handoverAlarm({ ...row, unit: null })).toMatchObject({
    high: 20,
    unit: "°C",
    conflict: false,
  });
});
it("T-25 · eine einzelne Belegung teilt einen offenen Bereich ohne Scheinänderungen", () => {
  const n = [
    { id: "bo", name: "Pumpe_BO01", description: "", counts: { DI: 10, DO: 0, AI: 0, AO: 0 } },
  ];
  const a = handoverIo(n, [], []).points;
  const b = handoverIo(n, modules, []).points;
  const changes = compareHandover([a], [b]).rows;
  expect(changes.length).toBeGreaterThan(0);
  expect(
    changes.every((c) => c.values[0] === "Geändert" && c.label === "Pumpe_BO01 · DI · 1"),
  ).toBe(true);
});
it("FA-818 · Positionsidentität folgt nur bestätigten Paaren bis zum Ursprung", async () => {
  const { siteIdentity } = await import("../src/index.ts");
  const pairs = new Map([
    ["C", { id: "B", pairs: [{ action: "match" as const, previousId: "p1", targetId: "p2" }] }],
    ["B", { id: "A", pairs: [{ action: "match" as const, previousId: "p0", targetId: "p1" }] }],
  ]);
  expect(siteIdentity(pairs, "C", "p2")).toEqual(siteIdentity(pairs, "A", "p0"));
  expect(siteIdentity(pairs, "C", "p0")).not.toEqual(siteIdentity(pairs, "A", "p0"));
});
