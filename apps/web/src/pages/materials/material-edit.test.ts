import { test, expect } from "vite-plus/test";
import { materialTakeoff } from "@infralink/domain";
import type { Article, MaterialLine } from "@infralink/domain";
import { mergeMaterials, toForm, toLines } from "./material-edit.ts";
import { materialSheets } from "@infralink/domain";
const definition = {
  manufacturer: "M",
  number: "K1",
  model: "Klemme",
  unit: "Stk.",
  supplier: "M",
  priceReference: "K",
  datasheet: "Revision B",
  accessories: [],
  alternatives: [],
};
const part: Article = { id: "k", version: 1, familyId: "a", definition };
const motor: Article = {
  ...part,
  id: "m",
  familyId: "b",
  definition: {
    ...definition,
    number: "M1",
    model: "Antrieb",
    accessories: [{ articleId: "k", quantity: 2000 }],
  },
};
const articles = [part, motor];
const valve: MaterialLine = {
  id: "1",
  note: "",
  source: { kind: "device", id: "d", version: 1, label: "R03Vtl14", controllerId: "B" },
  stage: "confirmed",
  quantity: 1500,
  articleId: "m",
  choiceId: null,
  accessories: ["k"],
};
const saved = {
  id: "r",
  projectId: "p",
  projectName: "Projekt",
  version: 1,
  name: "Vorprojekt",
  lines: [valve],
  savedAt: "2026-12-11T12:00:00Z",
  totals: materialTakeoff(
    [valve],
    articles,
    [valve.source].filter((x) => x !== null),
  ).totals,
};
test("FA-708 FA-819 · Mengen- und Notizänderungen bleiben getrennt, abweichende Mengen benötigen Entscheid", () => {
  const form = toForm(saved);
  const assign = (quantity: number, note = "") =>
    toForm({ ...saved, lines: [{ ...valve, quantity, note }] });
  const draft = assign(2000);
  expect(toLines(form)).toEqual([valve]);
  const next = mergeMaterials(form, draft, assign(1500, "Umbau"), articles);
  expect(next.pending).toBe(0);
  expect(toLines(next.value)[0]).toMatchObject({ quantity: 2000, note: "Umbau" });
  const other = assign(3000);
  const conflict = mergeMaterials(form, draft, other, articles);
  expect(conflict.pending).toBe(1);
  const choice = conflict.conflicts[0];
  if (!choice) {
    throw Error("Menge");
  }
  expect(mergeMaterials(form, draft, other, articles, { [choice.key]: "theirs" }).value).toEqual(
    other,
  );
});
test("T-26 · Ausgabe enthält Fachwerte, Zubehör und alle drei Mengenarten. Vergleich inklusive Entfall.", () => {
  const sheets = materialSheets(
    { ...saved, version: 2, name: "Ausführung", totals: [], lines: [] },
    articles,
    saved,
  );
  expect(sheets.find((s) => s.name === "Mengenänderung")?.rows.some((r) => r.includes(-3))).toBe(
    true,
  );
  const full = materialSheets(saved, articles);
  expect(full.find((s) => s.name === "Positionen")?.rows).toHaveLength(2);
  expect(full.find((s) => s.name === "Material")?.columns).toEqual(
    expect.arrayContaining(["Geschätzt", "Bestätigt", "Manuell"]),
  );
  expect(full.find((s) => s.name === "Positionen")?.rows[1]).toEqual(
    expect.arrayContaining(["R03Vtl14", "Zubehör", 3]),
  );
});

test("FA-819 · Parallele Änderungen an Bezug und Artikel erzeugen keine ungeprüfte Kombination", () => {
  const base = toForm(saved);
  const moved = toForm({
    ...saved,
    lines: [
      {
        ...valve,
        source: { id: "Z", version: 1, controllerId: "B", kind: "device", label: "R04Vtl03" },
      },
    ],
  });
  const replaced = toForm({ ...saved, lines: [{ ...valve, articleId: "k", accessories: [] }] });
  const more = toForm({ ...saved, lines: [{ ...valve, quantity: 3000 }] });
  for (const local of [moved, more]) {
    const pending = mergeMaterials(base, local, replaced, articles);
    expect(pending.pending).toBe(1);
    const key = pending.conflicts[0]?.key ?? "";
    expect(mergeMaterials(base, local, replaced, articles, { [key]: "mine" }).value).toEqual(local);
    expect(mergeMaterials(base, local, replaced, articles, { [key]: "theirs" }).value).toEqual(
      replaced,
    );
  }
});
