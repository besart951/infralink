import { describe, expect, it } from "vite-plus/test";
import { inspectionPlan, handoverRow } from "../src/index.ts";
import type { HandoverSheet } from "../src/index.ts";

const objectName = "B015_228_2111_BAA_R03Vtl14_BO01";
function table(name: string, columns: Array<string>, rows: HandoverSheet["rows"]): HandoverSheet {
  return { name, columns, rows };
}
const sources = [
  table(
    "Feldgeräte",
    ["Feldgerät", "Anlage", "Raum-Nr.", "BMK"],
    [handoverRow("d", "Vtl14", ["Vtl14", "2111", "1-146", "V14"])],
  ),
  table(
    "BACnet",
    ["Object Name", "Feldgerät", "Description"],
    [handoverRow("o", objectName, [objectName, "Vtl14", "Freigabe"])],
  ),
  table(
    "I-O",
    [
      "Object Name",
      "Typ",
      "Nr.",
      "Anzahl",
      "Stand",
      "Steckplatz",
      "Modul",
      "Kanal",
      "Klemme",
      "Anschluss",
    ],
    [
      handoverRow("o/DO/1", objectName + " · DO · 1", [
        objectName,
        "DO",
        1,
        1,
        "Belegt",
        "S01",
        "Modul 1",
        "Q1",
        "X1.1",
        "M1",
      ]),
      handoverRow("o/DI/1", objectName + " · DI · 1", [objectName, "DI", 1, 1, "Offen"]),
    ],
  ),
  table(
    "Kanäle",
    ["Steckplatz", "Kanal", "Stand"],
    [
      handoverRow("m/a", "S01 · Q1", ["S01", "Q1", "Belegt"]),
      handoverRow("m/b", "S01 · Q2", ["S01", "Q2", "Reserve"]),
    ],
  ),
  table(
    "Funktionen",
    ["Funktion", "Anwendung", "Angabe", "Wert", "Stand"],
    [
      handoverRow("f1/a/q", "Aus · 1 · Prüfschritt 1", [
        "Aus",
        1,
        "Prüfschritt 1",
        "Freigabe prüfen",
        "Erfasst",
      ]),
      handoverRow("f1/text", "Aus · 1 · Beschreibung", [
        "Aus",
        1,
        "Beschreibung",
        "Betriebsart",
        "Erfasst",
      ]),
      handoverRow("f1/e/q", "Aus · 1 · Erwartetes Ergebnis 1", [
        "Aus",
        1,
        "Erwartetes Ergebnis 1",
        "Aus",
        "Erfasst",
      ]),
    ],
  ),
];
describe("FA-821 · T-28 · Manuelle Prüfpunkte für 228 1111 00", () => {
  it("trennt Gerät, Objekt, DO, DI und freien Kanal, verbindet Punkttest und Erwartung", () => {
    const plan = inspectionPlan(sources);
    const { rows, total } = plan.page([]);
    expect(total).toBe(6);
    expect(rows.map((r) => r.key)).toEqual([
      "device/d",
      "point/o",
      "connection/o/DO/1",
      "connection/o/DI/1",
      "channel/m/b",
      "function/f1/a/q",
    ]);
    expect(plan.item("device/d")?.detail).toContain("1-146");
    expect(plan.item("connection/o/DO/1")?.detail).toContain("X1.1");
    expect(plan.item("connection/o/DI/1")?.detail).toContain("Offen");
    expect(plan.item("connection/o/DI/2")).toBeNull();
    expect(plan.item("function/f1/a/q")).toMatchObject({
      detail: expect.stringContaining("Freigabe prüfen"),
      expected: "Aus",
    });
    expect(plan.page([], { q: "x1.1" }).total).toBe(1);
    expect(plan.page([], { state: "passed" }).total).toBe(0);
  });
});

it("T-28 · nummeriert AP bis AS auch bei langer Lücke einzeln und fasst nur ungeprüfte Folgen in der Ausgabe zusammen", () => {
  const plan = inspectionPlan([
    table(
      "I-O",
      ["Object Name", "Typ", "Nr.", "Anzahl", "Stand"],
      [
        handoverRow("o/DI/1-32767", "MI01 · DI · 1–32767", [
          "MI01",
          "DI",
          "1–32767",
          32_767,
          "Offen",
        ]),
      ],
    ),
  ]);
  const first = {
    key: "connection/o/DI/3",
    version: 1,
    outcome: "failed" as const,
    note: "Keine Rückmeldung",
    photoId: null,
    author: "Prüfung",
    by: "p1",
    at: "2026-12-09T12:00:00.000Z",
  };
  const entries = [first];
  expect(plan.page(entries, { offset: 32_765, state: "open" })).toMatchObject({
    total: 32_766,
    rows: [{ key: "connection/o/DI/32767", quantity: 1 }],
  });
  expect(plan.page(entries, { state: "failed" })).toMatchObject({
    total: 1,
    rows: [{ label: "MI01 · DI · 3", latest: entries[0] }],
  });
  expect(plan.page(entries, { file: true }).rows.map((r) => r.quantity)).toEqual([2, 1, 32_764]);
  expect(plan.page(entries, { q: "DI · 17" }).total).toBe(1111);
  expect(
    plan.page(entries, { q: "DI · 1" }).rows.every((r) => r.label.startsWith("MI01 · DI · 1")),
  ).toBe(true);
  expect(plan.page(entries, { q: "DI · 32766" }).rows[0]?.key).toBe("connection/o/DI/32766");
  expect(plan.page(entries, { q: "DI · 3" }).total).toBe(3879);
  expect(plan.item("connection/o/DI/03")).toBeNull();
  expect(plan.item("connection/o/DI/0")).toBeNull();
  expect(plan.item("connection/o/DI/32768")).toBeNull();
  const again = { ...first, version: 2, outcome: "passed" as const, note: "Rückmeldung ok" };
  const last = plan.page([...entries, again]);
  expect(
    plan.page([{ ...first, photoId: "bild-1" }, again], { q: "bild-1" }).rows[0]?.latest,
  ).toEqual(again);
  expect(last.counts).toEqual({ passed: 1, failed: 0, blocked: 0, open: 32_766 });
  expect(last.rows.find((r) => r.key === again.key)?.latest).toEqual(again);
  expect(plan.page(entries).counts.passed).toBe(0);
});
