import { expect, test } from "vite-plus/test";
import { captureB5Reference, referenceRows, columnIndex } from "../src/index.ts";
import type { B5Row, B5Cell } from "../src/index.ts";

const row = (cells: Record<string, B5Cell>) => {
  const result: Array<B5Cell> = Array.from({ length: 59 }, () => null);
  for (const [column, value] of Object.entries(cells)) {
    result[columnIndex(column)] = value;
  }
  return result;
};
const name = "B015_228_1111_AAA_R03Vtl14_AO01";
const current = [
  ...Array.from({ length: 13 }, () => row({})),
  row({ X: 1 }),
  row({ N: "IWS Code:", Q: "B015" }),
  row({ N: "Gebäudegruppe:", Q: 228 }),
  row({ N: "Anlageart/Laufnummer:", Q: 1111 }),
  row({}),
  row({ B: name, C: "Ventil auf", S: "auf", T: 10, M: false, X: 1, AO: 10 }),
];
const source = current.map((r) => r.map((v) => String(v ?? "")));
source[0] = row({ H: "Revidiert:", I: "1899-12-29T23:00:00.000Z" }).map((v) => String(v ?? ""));
source[13] = row({ X: 0 }).map((v) => String(v ?? ""));
source[18] = row({ B: name, C: "Ventil auf ", S: "auf ", T: 11, M: true, X: "-", AO: 11 }).map(
  (v) => String(v ?? ""),
);
source.push(
  row({ N: "Gebäudegruppe:", Q: 228, AV: "AB" }).map((v) => String(v ?? "")),
  row({ AV: "CD" }).map((v) => String(v ?? "")),
);
test("T-03 #122 – jede Quellzeile eines doppelten Namens und die vereinbarte Zuordnung bleiben nachvollziehbar", () => {
  const first = source[18] ?? [];
  const renamed = [...first];
  renamed[1] = "abweichender Name";
  const saved = captureB5Reference(
    [...source.slice(0, 18), renamed, first],
    current,
    new Map([[19, name]]),
  );
  expect(saved.notes).toContainEqual([
    19,
    "Abweichender Quellname",
    "abweichender Name",
    "",
    "",
    name,
  ]);
  expect(saved.notes.filter((n) => n[1] === "Doppelter Name").map((n) => n[0])).toEqual([19, 20]);
  expect(
    referenceRows(current, saved)
      .slice(18)
      .map((r) => r[1]),
  ).toEqual([name]);
});
test("T-03 #211 – umbenannte Anlagen behalten ihren aktuellen Namen", () => {
  const updated = [...current];
  updated[16] = row({ N: "Anlageart/Laufnummer:", Q: 1111, R: "Neuer Name" });
  const restored = referenceRows(updated, captureB5Reference(source, current, new Map()));
  expect(read(restored, 17, "R")).toBe("Neuer Name");
  expect(restored).toHaveLength(updated.length);
});
const reference = () => captureB5Reference(source, current, new Map());
function read(rows: ReadonlyArray<B5Row>, line: number, col: string) {
  return rows[line - 1]?.[columnIndex(col)];
}
test("T-03 #210 #211 #212 – Kopf, Teilblock und Herkunft ohne künstliche Gerätenamen", () => {
  const ref = reference();
  const rows = referenceRows(current, ref);
  expect(read(rows, 1, "I")).toEqual(new Date("1899-12-29T23:00:00.000Z"));
  expect(read(rows, 20, "AV")).toBe("AB");
  expect(ref.notes).toContainEqual([21, "Ohne Namen", "", "", "CD"]);
  expect(rows).toHaveLength(20);
});
test("T-03 #213 #124 #125 #126 – historische Werte nur bei unveränderten Zeilen", () => {
  const ref = reference();
  const rows = referenceRows(current, ref);
  expect(["C", "S", "T", "M", "X", "AO"].map((c) => read(rows, 19, c))).toEqual([
    "Ventil auf ",
    "auf ",
    11,
    true,
    "-",
    11,
  ]);
  expect(read(rows, 14, "X")).toBe(0);
  expect(read(current, 19, "M")).toBe(false);
  const changed = referenceRows(
    [...current.slice(0, 18), row({ B: name, C: "neu", M: false, X: 1, AO: 9 })],
    ref,
  );
  expect(["C", "M", "X", "AO"].map((c) => read(changed, 19, c))).toEqual(["neu", false, 1, 9]);
  expect(read(changed, 14, "X")).toBe(1);
  expect(read(changed, 20, "AV")).toBe("AB");
});
test("T-03 #122 – neue oder gelöschte Objekte ändern die Gruppierung ohne alte Zeilen einzufügen", () => {
  const rows = referenceRows([...current.slice(0, 18), row({ B: name + "neu" })], reference());
  expect(rows.slice(18).map((r) => r[1])).toEqual([name + "neu"]);
});

test("T-03 #122 #212 – beide BMK der Dublette und die leere Trennzeile bleiben typgetreu als Herkunft erhalten", () => {
  const duplicate = row({ B: name, F: "02", M: true, BG: 12 });
  const raw = [...source, duplicate.map((v) => String(v ?? ""))];
  const saved = captureB5Reference(raw, current, new Map(), [], [], (line) =>
    line === 22 ? duplicate : line === 19 ? row({ B: name, F: "01" }) : row({ AV: "CD" }),
  );
  expect(saved.sourceRows?.map((entry) => entry.line)).toEqual([19, 21, 22]);
  expect(saved.sourceRows?.map((entry) => entry.cells[4])).toEqual(["01", null, "02"]);
  expect(saved.sourceRows?.[2]?.cells[11]).toBe(true);
  expect(saved.sourceRows?.[2]?.cells[57]).toBe(12);
  expect(referenceRows(current, saved).filter((r) => r[1] === name)).toHaveLength(1);
});

test("T-03 #212 – namenlose Inhalte in B–BG auch ohne Stempel erhalten, leere Zeilen auslassen", () => {
  const typed = [
    row({ AT: " Nur Herkunft " }),
    row({ BG: 0 }),
    row({ M: false }),
    row({}),
    row({ A: "Rand" }),
    row({ C: "  " }),
  ];
  const raw = typed.map((entry) => entry.map((v) => String(v ?? "")));
  const saved = captureB5Reference(
    [...source.slice(0, 18), ...raw],
    current,
    new Map(),
    [],
    [],
    (line) => typed[line - 19] ?? [],
  );
  expect(saved.notes.map(([line]) => line)).toEqual([19, 20, 21]);
  expect(saved.sourceRows?.map((entry) => entry.line)).toEqual([19, 20, 21]);
  expect(saved.sourceRows?.[0]?.cells[columnIndex("AT") - 1]).toBe(" Nur Herkunft ");
  expect(saved.sourceRows?.[1]?.cells[columnIndex("BG") - 1]).toBe(0);
  expect(saved.sourceRows?.[2]?.cells[columnIndex("M") - 1]).toBe(false);
});

test("T-03, FA-209 #243 · C4, C6 und C7 eines Busblatts nur im unveränderten Referenzstand zurückgeben", () => {
  const live = [...current];
  live[3] = row({ C: "B015_228_1111_ABA" });
  live[5] = row({ C: "Klimazentrale" });
  live[6] = row({ C: "B15 1-125" });
  const raw = live.map((line) => line.map((cell) => String(cell ?? "")));
  for (const [index, value] of [
    [3, ""],
    [5, "(B-PAT)"],
    [6, "UG01"],
  ] as const) {
    raw[index] = row({ C: value }).map((cell) => String(cell ?? ""));
  }
  const saved = captureB5Reference(raw, live, new Map());
  const projected = referenceRows(live, saved);
  expect(read(projected, 4, "C") ?? "").toBe("");
  expect(read(projected, 6, "C")).toBe("(B-PAT)");
  expect(read(projected, 7, "C")).toBe("UG01");
  expect(read(live, 7, "C")).toBe("B15 1-125");
  const changed = [...live];
  changed[6] = row({ C: "B15 8-Dach" });
  expect(read(referenceRows(changed, saved), 7, "C")).toBe("B15 8-Dach");
});
