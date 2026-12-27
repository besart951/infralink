import { test, expect } from "vite-plus/test";
import {
  materialTakeoff,
  materialDeltas,
  validArticle,
  parseQuantity,
  materialTargets,
} from "../src/index.ts";
import type { Article, MaterialLine, MaterialSource } from "../src/index.ts";
const specs = {
  manufacturer: "Beispiel",
  model: "Aufputz",
  number: "AS-1",
  unit: "Stk.",
  supplier: "Beispiel",
  datasheet: "Quelle A",
  priceReference: "A1",
  accessories: [],
  alternatives: [],
};
const clamp: Article = { id: "A", version: 1, familyId: "a", definition: specs };
const substitute: Article = {
  id: "B",
  version: 1,
  familyId: "b",
  definition: { ...specs, number: "V-2" },
};
const valve: Article = {
  id: "C",
  version: 1,
  familyId: "c",
  definition: {
    ...specs,
    number: "V-1",
    accessories: [{ articleId: "A", quantity: 2000 }],
    alternatives: ["B"],
  },
};
const catalog = [clamp, substitute, valve];
const source: MaterialSource = {
  id: "V1",
  kind: "device",
  label: "R03Vtl14",
  version: 1,
  controllerId: "SPS",
};
const line: MaterialLine = {
  id: "L1",
  articleId: "C",
  choiceId: null,
  accessories: ["A"],
  stage: "confirmed",
  quantity: 1000,
  source,
  note: "",
};
const take = (lines: Array<MaterialLine>, targets = [source]) =>
  materialTakeoff(lines, catalog, targets);
test("FA-819 · Mengeneinheiten verlustfrei bis 0,001 und kein Nullmaterial", () => {
  expect(parseQuantity("1,125")).toBe(1125);
  expect(parseQuantity("0.001")).toBe(1);
  for (const invalid of ["0", "-1", "1.0001", "0e2", "", "100000000000000000"]) {
    expect(parseQuantity(invalid)).toBeNull();
  }
});
test("FA-819 · Nur freigegebene, verschiedene Artikel als direktes Zubehör oder Alternative", () => {
  expect(validArticle(valve.definition, catalog, valve.familyId)).toBe(true);
  for (const alternatives of [["C"], ["A"], ["B", "B"], ["unbekannt"]]) {
    expect(validArticle({ ...valve.definition, alternatives }, catalog, valve.familyId)).toBe(
      false,
    );
  }
  expect(take([{ ...line, choiceId: "A" }]).issues.map((p) => p.code)).toContain("ALTERNATIVE");
  expect(take([{ ...line, choiceId: "B" }]).issues.map((p) => p.code)).toContain("ACCESSORY");
  expect(
    take([{ ...line, choiceId: "B", accessories: [] }]).totals.map((t) => t.article.id),
  ).toEqual(["B"]);
});
test("T-26 · Jede Zuordnung zählt einmal, mehrere Artikel am selben Gerät bleiben möglich", () => {
  const result = take([
    line,
    { ...line, id: "L2", articleId: "A", accessories: [], stage: "estimated", quantity: 3000 },
    { ...line, id: "L3", stage: "manual", source: null, note: "Klemmensatz", quantity: 2000 },
  ]);
  expect(result.issues).toEqual([]);
  expect(result.totals.find((t) => t.article.id === "A")).toMatchObject({
    confirmed: 2000,
    estimated: 3000,
    manual: 4000,
  });
  expect(result.totals.find((t) => t.article.id === "C")).toMatchObject({
    confirmed: 1000,
    estimated: 0,
    manual: 2000,
  });
  expect(take([line, { ...line, id: "L4" }]).issues.map((i) => i.code)).toContain("DUPLICATE");
  expect(take([{ ...line, stage: "manual", source: null }]).issues.map((i) => i.code)).toContain(
    "MANUAL",
  );
});
test("T-26 · Markierung nach Verknüpfung nicht mehr schätzen. Zwei Pläne mit einem Gerät erzeugen keine zusätzlichen Artikel", () => {
  const positions = [
    {
      id: "plan",
      version: 2,
      label: "Index B",
      positions: [{ id: "p", label: "Klappe" }],
      linked: [],
    },
  ];
  const first = materialTargets([source], positions);
  const suggestion = first.find((t) => t.kind === "plan");
  expect(suggestion).toBeDefined();
  const estimate: MaterialLine = { ...line, stage: "estimated", source: suggestion ?? null };
  expect(take([estimate], first).totals).toHaveLength(2);
  const bound = materialTargets(
    [source],
    ["plan", "plan2"].map((id) => ({
      id,
      label: id,
      version: 3,
      positions: [{ id: "p", label: "Klappe" }],
      linked: ["p"],
    })),
  );
  expect(bound).toEqual([source]);
  expect(take([estimate], bound).issues.map((i) => i.code)).toContain("SOURCE");
  expect(take([estimate], bound).totals).toEqual([]);
});
test("T-26 · Änderungen nach Artikel und Mengenart, inklusive Entfall und Zubehör", () => {
  const deltas = materialDeltas(
    take([line]).totals,
    take([{ ...line, choiceId: "B", accessories: [], quantity: 3000 }]).totals,
  );
  expect(deltas.map((x) => [x.article.id, x.confirmed])).toEqual([
    ["A", -2000],
    ["C", -1000],
    ["B", 3000],
  ]);
});

test("FA-819 · Beim Entfall der ersten von zwei Fassungen gilt die Mindermenge genau dieser Fassung", () => {
  const first = { article: clamp, confirmed: 1000, estimated: 0, manual: 0 };
  const second = { ...first, article: { ...clamp, version: 2, id: "A2" } };
  expect(materialDeltas([first, second], [second])).toEqual([{ ...first, confirmed: -1000 }]);
});
