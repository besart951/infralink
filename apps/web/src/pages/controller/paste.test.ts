import { expect, test } from "vite-plus/test";
import { parseCells, pasteIssue } from "./paste.ts";

const rows = (text: string) => {
  const result = parseCells(text);
  return result.ok ? result.value : undefined;
};
test("FA-554 #136: Excel trennt Zeilen und Zellen, auch am Rand", () => {
  expect(rows("A\t\t3\r\n\tB\t\r\n")).toEqual([
    ["A", "", "3"],
    ["", "B", ""],
  ]);
  expect(rows("a\n\nb\n\n")).toEqual([["a"], [""], ["b"], [""]]);
  expect(rows('"a\tb"\t"Text ""A"""\r"c\nd"\t')).toEqual([
    ["a\tb", 'Text "A"'],
    ["c\nd", ""],
  ]);
  expect(rows('"offen\t1')).toBeUndefined();
  expect(rows("a\t".repeat(501))).toBeUndefined();
});

test("FA-554, PR-14: Excel-Werte vor der Übernahme prüfen", () => {
  const catalog = { stateTexts: [{ text: "Ein;Aus" }], notificationClasses: [{ number: 98 }] };
  const object = { type: "NC", address: 98 } as const;
  expect(pasteIssue("textFix", "a".repeat(120), object, catalog)).toBeUndefined();
  expect(pasteIssue("textFix", "a".repeat(121), object, catalog)).toBeDefined();
  expect(pasteIssue("textFix", "a\nb", object, catalog)).toBeDefined();
  expect(pasteIssue("stateText", "Ein;Aus", object, catalog)).toBeUndefined();
  expect(pasteIssue("stateText", "Unbekannt", object, catalog)).toBe("Fehlt in B2");
  expect(pasteIssue("nc", "98", object, catalog)).toBeUndefined();
  expect(pasteIssue("nc", "", object, catalog)).toBeUndefined();
  expect(pasteIssue("nc", "97", object, catalog)).toBe("Abweichung von NC-Adresse");
  expect(pasteIssue("nc", "97", { type: "AO", address: 1 }, catalog)).toBe("Fehlt in B3");
});
