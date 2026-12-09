import { CONTROLLER_ACTIONS, CONTROLLER_STATUSES } from "@infralink/domain";
import { describe, expect, test } from "vite-plus/test";
import {
  actionInfo,
  historyChanges,
  historyLabel,
  statusLabel,
  valueText,
} from "./review-labels.ts";

describe("Texte für Prüfen und Freigeben (Pflichtenheft 2.4)", () => {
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
