import { describe, expect, test } from "vite-plus/test";
import {
  applyControllerAction,
  availableActions,
  canEdit,
  mayComment,
  mayConfirmDeviations,
  mayReadHistory,
} from "../src/index.ts";

describe("Statusübergänge (FA-701, Pflichtenheft 2.4)", () => {
  test("ganzer Weg vom Entwurf bis zur Abnahme", () => {
    expect(applyControllerAction("draft", "submit-phase-3", "planner")).toEqual({
      ok: true,
      value: "review-phase-3",
    });
    expect(applyControllerAction("review-phase-3", "release-phase-3", "owner")).toEqual({
      ok: true,
      value: "released-phase-3",
    });
    expect(applyControllerAction("released-phase-3", "start-execution", "owner")).toEqual({
      ok: true,
      value: "execution-phase-5",
    });
    expect(applyControllerAction("execution-phase-5", "submit-phase-5", "contractor")).toEqual({
      ok: true,
      value: "review-phase-5",
    });
    expect(applyControllerAction("review-phase-5", "accept", "owner")).toEqual({
      ok: true,
      value: "accepted",
    });
  });

  test("Zurückweisen führt in die Bearbeitung zurück", () => {
    expect(applyControllerAction("review-phase-3", "reject-phase-3", "owner")).toEqual({
      ok: true,
      value: "draft",
    });
    expect(applyControllerAction("review-phase-5", "reject-phase-5", "owner")).toEqual({
      ok: true,
      value: "execution-phase-5",
    });
  });

  test("Revision öffnen nur durch Bauherr/MTE", () => {
    expect(applyControllerAction("accepted", "reopen-to-draft", "owner")).toEqual({
      ok: true,
      value: "draft",
    });
    expect(applyControllerAction("accepted", "reopen-to-execution", "planner")).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", action: "reopen-to-execution", role: "planner" },
    });
  });

  test("Freigabe Phase 3 lässt sich als Revision zurück auf Entwurf öffnen", () => {
    expect(applyControllerAction("released-phase-3", "reopen-to-draft", "owner")).toEqual({
      ok: true,
      value: "draft",
    });
    expect(applyControllerAction("released-phase-3", "reopen-to-draft", "planner").ok).toBe(false);
  });

  test("unzulässiger Übergang ist ein Fehler", () => {
    expect(applyControllerAction("draft", "accept", "owner")).toEqual({
      ok: false,
      error: { code: "INVALID_TRANSITION", action: "accept", status: "draft" },
    });
  });

  test("Planer kann nicht freigeben", () => {
    expect(applyControllerAction("review-phase-3", "release-phase-3", "planner-admin").ok).toBe(
      false,
    );
  });

  test("Mandanten-Admin hat die Rechte des Bauherrn", () => {
    expect(availableActions("review-phase-5", "tenant-admin")).toEqual([
      "accept",
      "reject-phase-5",
    ]);
  });

  test("Lesezugriff hat keine Aktionen", () => {
    expect(availableActions("draft", "read-only")).toEqual([]);
  });
});

describe("Bearbeitungsrechte (FA-104, FA-105, T-07)", () => {
  test("Planer bearbeitet in Phase 5 nichts", () => {
    expect(canEdit("planner", "execution-phase-5", "p-object")).toBe(false);
    expect(canEdit("planner", "execution-phase-5", "structure")).toBe(false);
  });

  test("Unternehmer bearbeitet in Phase 5 U-Objekte und Ausführungsdaten, aber keine P-Objekte", () => {
    expect(canEdit("contractor", "execution-phase-5", "u-object")).toBe(true);
    expect(canEdit("contractor", "execution-phase-5", "execution-data")).toBe(true);
    expect(canEdit("contractor", "execution-phase-5", "p-object")).toBe(false);
  });

  test("Planer bearbeitet im Entwurf P- und U-Objekte, aber keine Ausführungsdaten", () => {
    expect(canEdit("planner", "draft", "u-object")).toBe(true);
    expect(canEdit("planner", "draft", "execution-data")).toBe(false);
  });

  test("Planer bearbeitet in Phase 5 auch keine U-Objekte", () => {
    expect(canEdit("planner", "execution-phase-5", "u-object")).toBe(false);
  });

  test("Planer-Admin erbt die Rechte des Planers", () => {
    expect(canEdit("planner-admin", "draft", "structure")).toBe(true);
  });

  test("gesperrte Stände sind für alle gesperrt", () => {
    expect(canEdit("owner", "released-phase-3", "structure")).toBe(false);
    expect(canEdit("owner", "accepted", "u-object")).toBe(false);
    expect(canEdit("owner", "review-phase-3", "p-object")).toBe(false);
  });

  test("Bauherr bearbeitet alles in offenen Ständen", () => {
    expect(canEdit("owner", "draft", "u-object")).toBe(true);
  });
});

describe("Prüfen: Abweichungen und Kommentare (PR-18, FA-705)", () => {
  test("nur die Bauherrschaft bestätigt, und nur während einer Prüfung", () => {
    expect(mayConfirmDeviations("review-phase-3", "owner")).toBe(true);
    expect(mayConfirmDeviations("review-phase-5", "tenant-admin")).toBe(true);
    expect(mayConfirmDeviations("draft", "owner")).toBe(false);
    expect(mayConfirmDeviations("review-phase-3", "planner")).toBe(false);
  });

  test("Historie: Bauherrschaft, Planer und Unternehmer mit Berechtigung, keine Leserechte (Pflichtenheft 7.2)", () => {
    expect(mayReadHistory("owner")).toBe(true);
    expect(mayReadHistory("tenant-admin")).toBe(true);
    expect(mayReadHistory("planner")).toBe(true);
    expect(mayReadHistory("contractor")).toBe(true);
    expect(mayReadHistory("read-only")).toBe(false);
  });

  test("Lesende kommentieren nicht", () => {
    expect(mayComment("contractor")).toBe(true);
    expect(mayComment("read-only")).toBe(false);
  });
});
