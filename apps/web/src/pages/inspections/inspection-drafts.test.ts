import { it, expect } from "vite-plus/test";
import { reviewDrafts } from "./inspection-drafts.ts";
import type { InspectionItem, InspectionEntry } from "@infralink/domain";
const item: InspectionItem = {
  key: "connection/bo/DO/1",
  kind: "connection",
  label: "BO01 · DO · 1",
  quantity: 1,
  expected: null,
  detail: "X1.1",
};
const entry: InspectionEntry = {
  key: item.key,
  author: "Team",
  by: "test",
  at: "2026-12-18T15:00:00.000Z",
  outcome: "blocked",
  note: "Klärung offen",
  version: 3,
  photoId: null,
};
it("FA-708 · T-28 · markiert nur konkurrierende Prüfpunkte und verlangt Fehlgrund und Ergebnis auch für ausgeblendete Entwürfe", () => {
  const draft = { item, previous: 2, note: "", outcome: "failed" as const, jpeg: null };
  const second = {
    ...draft,
    item: { ...item, key: "device/ventil" },
    outcome: "passed" as const,
    previous: 0,
  };
  const conflict = reviewDrafts([draft, second], [entry]);
  expect(conflict.conflicts).toEqual([{ draft, current: entry }]);
  expect(conflict.invalid?.item.key).toBe(draft.item.key);
  expect(conflict.changes).toEqual([]);
  expect(reviewDrafts([{ ...draft, outcome: "", note: "Kommentar" }], []).invalid).toBeDefined();
  const ready = reviewDrafts([{ ...draft, previous: 3, note: "Kontakt prüfen" }, second], [entry]);
  expect(ready.conflicts).toEqual([]);
  expect(ready.changes).toEqual([
    { key: item.key, previous: 3, note: "Kontakt prüfen", outcome: "failed", jpeg: null },
    { key: second.item.key, previous: 0, note: "", outcome: "passed", jpeg: null },
  ]);
});

import { inspectionSearch, filterQuery } from "./inspection-search.ts";
it("T-28 · Filter stehen im Link, Eingaben und fremde Parameter bleiben ausserhalb", () => {
  const raw = {
    term: "X2.1",
    result: "failed",
    category: "connection",
    offset: 30,
    jpeg: "private",
  };
  const query = inspectionSearch(raw);
  expect(query).toEqual({ term: "X2.1", result: "failed", category: "connection", offset: 30 });
  expect(inspectionSearch({ term: 1234, result: "invalid", category: "any", offset: -1 })).toEqual({
    term: "1234",
  });
  expect(filterQuery({ q: "", state: "", kind: "", offset: 0 })).toEqual({});
});
