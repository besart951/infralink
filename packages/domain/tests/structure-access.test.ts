import { describe, expect, test } from "vite-plus/test";
import type { CabinetAssignment, Member } from "../src/index.ts";
import {
  canEditMasterData,
  canEditStructure,
  canManageProjects,
  canViewCabinet,
  FZAG_NAMING_SCHEME,
  renameObjectName,
} from "../src/index.ts";

const admin: Member = { userId: "a", companyId: "fzag", companyType: "owner", isAdmin: true };
const mte: Member = { userId: "m", companyId: "fzag", companyType: "owner", isAdmin: false };
const planner: Member = { userId: "p", companyId: "ing", companyType: "planner", isAdmin: false };
const contractor: Member = {
  userId: "c",
  companyId: "ga",
  companyType: "contractor",
  isAdmin: false,
};

const openPhase3Edit: CabinetAssignment = {
  projectStatus: "open",
  phase: "phase-3",
  access: "edit",
};

describe("Stammdaten und Projekte (Pflichtenheft 2.3)", () => {
  test("Gebäudegruppen, IWS-Codes und Projekte pflegt der Bauherr", () => {
    expect(canEditMasterData(admin)).toBe(true);
    expect(canEditMasterData(mte)).toBe(true);
    expect(canEditMasterData(planner)).toBe(false);
    expect(canManageProjects(mte)).toBe(true);
    expect(canManageProjects(planner)).toBe(false);
  });
});

describe("Schaltschränke sehen und bearbeiten (FA-104, FA-302)", () => {
  test("Bauherr sieht und bearbeitet alle Schaltschränke", () => {
    expect(canViewCabinet(mte, [])).toBe(true);
    expect(canEditStructure(mte, [])).toBe(true);
  });

  test("Planer sieht nur Schaltschränke seiner Projekte und bearbeitet sie in Phase 3", () => {
    expect(canViewCabinet(planner, [])).toBe(false);
    expect(canViewCabinet(planner, [openPhase3Edit])).toBe(true);
    expect(canEditStructure(planner, [openPhase3Edit])).toBe(true);
  });

  test("Planer bearbeitet nicht in Phase 5, nicht nur lesend und nicht in abgeschlossenen Projekten", () => {
    expect(canEditStructure(planner, [{ ...openPhase3Edit, phase: "phase-5" }])).toBe(false);
    expect(canEditStructure(planner, [{ ...openPhase3Edit, access: "read-only" }])).toBe(false);
    expect(canEditStructure(planner, [{ ...openPhase3Edit, projectStatus: "closed" }])).toBe(false);
    expect(canViewCabinet(planner, [{ ...openPhase3Edit, projectStatus: "closed" }])).toBe(true);
  });

  test("Unternehmer pflegt keine Struktur", () => {
    expect(canEditStructure(contractor, [openPhase3Edit])).toBe(false);
    expect(canViewCabinet(contractor, [openPhase3Edit])).toBe(true);
  });
});

describe("Umbenennen abhängiger Objektnamen (FA-201, FA-204)", () => {
  const name = "B015_228_2111_BAA_R03Vtl14_AO01";

  test("IWS-Code B15 → B16 ändert nur den ersten Baustein", () => {
    expect(
      renameObjectName(name, { iws: { letter: "B", number: 16 } }, FZAG_NAMING_SCHEME),
    ).toEqual({
      ok: true,
      value: "B016_228_2111_BAA_R03Vtl14_AO01",
    });
  });

  test("Anlage 2111 → 2112 ändert nur den Anlagenbaustein", () => {
    expect(renameObjectName(name, { plant: 2112 }, FZAG_NAMING_SCHEME)).toEqual({
      ok: true,
      value: "B015_228_2112_BAA_R03Vtl14_AO01",
    });
  });

  test("ungültiger Name bleibt unangetastet und meldet PR-02", () => {
    expect(renameObjectName("kaputt", { plant: 2112 }, FZAG_NAMING_SCHEME).ok).toBe(false);
  });
});
