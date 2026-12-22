import { expect, test } from "vite-plus/test";
import { suggestRoomNumber } from "../src/index.ts";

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
