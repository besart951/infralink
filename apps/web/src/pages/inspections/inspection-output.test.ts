import { it, expect } from "vite-plus/test";
import { inspectionSheets, inspectionText } from "./inspection-output.ts";
import type { InspectionView } from "../../api/inspection-queries.ts";
it("FA-821 · T-28 · dokumentiert Übergabe, Ergebnis, damaligen Namen und jede Nachprüfung", () => {
  const entry = {
    key: "device/v",
    outcome: "failed" as const,
    version: 1,
    note: "=X1",
    author: "Frau Muster",
    by: "konto",
    at: "2026-12-01T12:00:00.000Z",
    photoId: "bild-id",
  };
  const latest = {
    ...entry,
    version: 2,
    outcome: "passed" as const,
    note: "Erledigt",
    photoId: null,
  };
  const view: InspectionView = {
    source: {
      name: "Wartung",
      id: "s",
      controllerName: "228 1111 00 AAA",
      projectName: "Lüftung",
      projectId: "p",
      revisionNumber: 3,
      version: 7,
      savedAt: entry.at,
    },
    entries: [entry, latest],
    counts: { open: 0, blocked: 0, failed: 0, passed: 1 },
    editable: false,
    total: 1,
    versions: [],
    version: 2,
    rows: [
      {
        key: entry.key,
        label: "Ventil",
        kind: "device",
        detail: "1-146",
        latest,
        expected: null,
        quantity: 1,
      },
    ],
  };
  const result = inspectionSheets(view);
  expect(result.map((s) => s.name)).toEqual(["Übersicht", "Prüfpunkte", "Verlauf"]);
  expect(result[2]?.rows).toHaveLength(2);
  expect(result[1]?.rows[0]).toContain("Bestanden");
  expect(result[2]?.rows[0]).toContain("=X1");
  const report = inspectionText(view)
    .map((p) => p.text)
    .join(" ");
  for (const text of [
    "Prüfstand v2",
    "SPS-Revision 3",
    "Frau Muster",
    "Ventil",
    "Nicht bestanden",
    "bild-id",
    "Erledigt",
  ]) {
    expect(report).toContain(text);
  }
});
