import { CONTROLLER_ACTIONS, CONTROLLER_STATUSES } from "@infralink/domain";
import { describe, expect, test } from "vite-plus/test";
import {
  actionInfo,
  openDeviationSummary,
  historyChanges,
  historyLabel,
  statusLabel,
  valueText,
} from "./review-labels.ts";

describe("Texte für Prüfen und Freigeben (Pflichtenheft 2.4)", () => {
  test("PR-18 und T-16 zählen nur offene Objektabweichungen und Varianten", () => {
    expect(openDeviationSummary({ deviationCounts: { open: 0 }, projectTemplates: [] }).total).toBe(
      0,
    );
    expect(
      openDeviationSummary({ deviationCounts: { open: 10_234 }, projectTemplates: [] }).details,
    ).toMatch(/^Objektabweichungen: 10['’]234 · Varianten: 0$/);
    const open = { status: "open" } as const;
    const confirmed = { status: "confirmed" } as const;
    expect(
      openDeviationSummary({ deviationCounts: { open: 0 }, projectTemplates: [open] }).total,
    ).toBe(1);
    const deviationCounts = { open: 1, total: 2 };
    expect(openDeviationSummary({ deviationCounts, projectTemplates: [open, confirmed] })).toEqual({
      total: 2,
      details: "Objektabweichungen: 1 · Varianten: 1",
    });
    expect(
      openDeviationSummary({ deviationCounts, projectTemplates: [confirmed, confirmed] }).total,
    ).toBe(1);
  });

  test("jeder Status und jede Aktion hat einen Text", () => {
    expect(CONTROLLER_STATUSES.map(statusLabel)).toContain("In Prüfung Phase 3");
    expect(CONTROLLER_ACTIONS.map((action) => actionInfo(action).label)).toContain(
      "Zur Abnahme einreichen",
    );
    expect(actionInfo("accept").kind).toBe("record");
  });

  test("Werte und Historie lesbar", () => {
    expect(valueText({ DO: 1, AO: 0, DI: 1, AI: 0 })).toBe("DO 1, DI 1");
    expect(valueText(false)).toBe("nein");
    expect(valueText(null)).toBe("–");
    expect(historyLabel("bacnet_object", "update")).toBe("Objekt geändert");
    expect(historyLabel("deviation_confirmation", "bulk-update")).toBe("Abweichungen bestätigt");
  });

  test("Historie zeigt nur Geändertes ohne technische Schlüssel (FA-704)", () => {
    expect(
      historyChanges(
        { position: 2, templateVersion: 1, removedObjectNames: "" },
        { position: 2, templateVersion: 2, objects: 3, added: 0, removed: 0, controllerId: "c1" },
      ),
    ).toBe("Vorlagenversion: 1 → 2; Objekte: 3");
    expect(historyChanges({ status: "review-phase-3" }, { status: "released-phase-3" })).toBe(
      "Status: In Prüfung Phase 3 → Freigegeben Phase 3",
    );
    expect(historyChanges(null, { objectName: "B015_228_2111_BAA_R03Vtl14_AO01" })).toBe(
      "Object Name: B015_228_2111_BAA_R03Vtl14_AO01",
    );
  });
});
