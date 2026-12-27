import { expect, test } from "vite-plus/test";
import {
  applyFunctionBlock,
  bindFunctionTarget,
  functionChanges,
  functionSections,
  validateFunction,
} from "../src/index.ts";
import type { FunctionBlock, FunctionDevice } from "../src/index.ts";
const block: FunctionBlock = {
  id: "edition",
  version: 1,
  familyId: "one",
  definition: {
    name: "Ventilfreigabe",
    source: "Freigegebene Prüfgrundlage, Blatt 4",
    text: "Freigabe nach Anlagenschema prüfen.",
    parameters: [{ id: "position", label: "Stellung", unit: "%" }],
    references: [{ id: "valve", label: "Regelventil", point: true }],
    checks: [
      {
        id: "probe",
        action: "Stellsignal vergleichen",
        expected: "Entspricht dem bestätigten Wert",
      },
    ],
  },
};
const devices: Array<FunctionDevice> = [
  {
    id: "v",
    name: "B015_228_2111_BAA_R03Vtl14",
    version: 2,
    points: [{ id: "ao", name: "B015_228_2111_BAA_R03Vtl14_AO01", version: 1 }],
  },
];
test("FA-817 T-24 · fehlende Werte bleiben offen, reale 0 und bestätigtes AO01 werden bewahrt", () => {
  const item = applyFunctionBlock(block, "item");
  expect(validateFunction([item], [block], devices)).toEqual([]);
  const [section] = functionSections([item], [block]);
  expect(section?.open).toEqual(["Stellung", "Regelventil"]);
  expect(section?.fields.map((f) => f.value)).not.toContain("0 %");
  const target = bindFunctionTarget(devices, "v", "ao");
  const edited = {
    ...item,
    text: "Individueller Text",
    parameters: [{ id: "position", value: "0" }],
    references: [{ id: "valve", target }],
  };
  const now = functionSections([edited], [block]);
  expect(now[0]?.open).toEqual([]);
  expect(now[0]?.fields.map((f) => f.value)).toContain("0 %");
  expect(JSON.stringify(now)).toContain("B015_228_2111_BAA_R03Vtl14_AO01");
  expect(functionChanges(functionSections([item], [block]), now).map((d) => d.label)).toEqual([
    "Beschreibung",
    "Stellung",
    "Regelventil",
  ]);
  expect(validateFunction([edited], [block], devices)).toEqual([]);
  expect(validateFunction([edited], [block], [])).toContain("STALE_TARGET");
  expect(
    validateFunction(
      [edited],
      [block],
      devices.map((d) => ({ ...d, version: 3 })),
    ),
  ).toContain("STALE_TARGET");
  expect(block.definition.text).toBe("Freigabe nach Anlagenschema prüfen.");
});
test("FA-817 · nur Felder der gewählten Fassung, bestätigte Punkte des eigenen Geräts", () => {
  const item = applyFunctionBlock(block, "item");
  expect(bindFunctionTarget(devices, "v", "fremd")).toBeNull();
  expect(validateFunction([{ ...item, parameters: [] }], [block], devices)).toContain("STRUCTURE");
  expect(validateFunction([item, item], [block], devices)).toContain("STRUCTURE");
  expect(validateFunction([item], [], devices)).toContain("BLOCK");
  const target = bindFunctionTarget(devices, "v", null);
  expect(
    validateFunction([{ ...item, references: [{ id: "valve", target }] }], [block], devices),
  ).toContain("STALE_TARGET");
});

test("FA-817 · Ersetztes Ziel mit identischem Namen und gleicher Version bleibt im Vergleich sichtbar", () => {
  const item = applyFunctionBlock(block, "first");
  const linked = {
    ...item,
    references: [{ id: "valve", target: bindFunctionTarget(devices, "v", "ao") }],
  };
  const replacement = devices.map((d) => ({
    ...d,
    points: d.points.map((p) => ({ ...p, id: "other" })),
  }));
  const changed = {
    ...item,
    references: [{ id: "valve", target: bindFunctionTarget(replacement, "v", "other") }],
  };
  const changes = functionChanges(
    functionSections([item, { ...linked, id: "second" }], [block]),
    functionSections([item, { ...changed, id: "second" }], [block]),
  );
  expect(changes).toHaveLength(1);
  expect(changes[0]?.name).toContain("2.");
  expect(changes[0]?.after).not.toEqual(changes[0]?.before);
});
