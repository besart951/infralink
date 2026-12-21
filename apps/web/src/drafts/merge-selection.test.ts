import { expect, test } from "vite-plus/test";
import { mergeSelection } from "./merge-selection.ts";

test("FA-201, FA-208, FA-708: eigene Änderungen und parallele Zuordnungen bleiben erhalten", () => {
  const selected = new Set(["B15", "Q87"]);
  expect(mergeSelection(["A20", "B15"], selected, ["A20", "Y18"])).toEqual(new Set(["Y18", "Q87"]));
  expect(selected).toEqual(new Set(["B15", "Q87"]));
});

test("FA-208, FA-708: bereits belegte Zuordnung lässt sich nicht lösen", () => {
  expect(mergeSelection(["1111", "2111"], new Set(), ["1111", "2111"], ["2111"])).toEqual(
    new Set(["2111"]),
  );
});
