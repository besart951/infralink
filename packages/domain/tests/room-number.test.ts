import { expect, test } from "vite-plus/test";
import { suggestRoomNumber, b5RoomProposals } from "../src/index.ts";

test("FA-210 #232 – 2111/R10 aus Spalte R unabhängig von der Reihenfolge vorschlagen", () => {
  const texts = ["Zuluft 1-166", "1-166", "Decke 1-166", "", "1-166"];
  expect(suggestRoomNumber(texts)).toBe("1-166");
  expect(suggestRoomNumber(texts.toReversed())).toBe("1-166");
  expect(suggestRoomNumber(["Decke 0-221B"])).toBe("0-221B");
});

test("FA-210 #232 – leere, widersprüchliche und unspezifische Texte offenlassen", () => {
  for (const texts of [
    [""],
    ["G0", "G1"],
    ["Abluft G0 Zone 1, 2 & 3"],
    ["Zuluft 1-166", "Decke 1-168"],
    ["1-166 / 1-168"],
    ["B015_1-166X9"],
  ]) {
    expect(suggestRoomNumber(texts)).toBeNull();
  }
});

const line = (systemPart: string, textIndividual: string) => ({
  row: 2,
  apparatus: "Vtl",
  systemPart,
  textIndividual,
});

test("FA-210 #232: Widersprüchliche Köpfe betreffen alle genannten Räume derselben Anlage", () => {
  const a = line("R03", "1-146");
  const b = line("R14", "1-149");
  for (const [first, second] of [
    [a, b],
    [b, a],
  ] as const) {
    const rows = [
      { plant: 2111, ...a },
      { plant: 2111, ...b },
      { plant: 2111, ...first, additionalHeaders: [second] },
      { plant: 2112, ...a },
    ];
    const expected = [
      { key: "2111 R03", number: null, devices: 2, texts: ["1-146"] },
      { key: "2111 R14", number: null, devices: 2, texts: ["1-149"] },
      { key: "2112 R03", number: "1-146", devices: 1, texts: ["1-146"] },
    ];
    expect(b5RoomProposals(rows)).toEqual(expected);
    expect(b5RoomProposals(rows.toReversed())).toEqual(expected);
  }
});

test("FA-210 #242 · Geschoss, Kürzel und Montageort sind keine Raumvorschläge", () => {
  for (const text of ["UG01", "G01", "R01", "Z03", "Raum01", "G0 Zone 3", "8-Dach"]) {
    expect(suggestRoomNumber([text])).toBeNull();
  }
  expect(suggestRoomNumber(["Decke 01-125"])).toBe("01-125");
  expect(suggestRoomNumber(["01-125", "1-125"])).toBeNull();
  const device = {
    plant: 2111,
    ...line("Z03", "G0 Zone 3"),
    specification: { mountingLocation: "G1 Küche 1-144" },
  };
  expect(b5RoomProposals([device])).toMatchObject([{ key: "2111 Z03", number: null }]);
  expect(b5RoomProposals([{ ...device, systemPart: "R00" }])).toEqual([]);
});
