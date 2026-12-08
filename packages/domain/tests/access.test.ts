import { describe, expect, test } from "vite-plus/test";
import type { Member } from "../src/index.ts";
import {
  canAssignToProject,
  canManageCompanies,
  canManageMember,
  canManageTenant,
  memberRole,
  projectRole,
} from "../src/index.ts";

const mteAdmin: Member = {
  userId: "u-admin",
  companyId: "fzag",
  companyType: "owner",
  isAdmin: true,
};
const mte: Member = { userId: "u-mte", companyId: "fzag", companyType: "owner", isAdmin: false };
const plannerAdmin: Member = {
  userId: "u-pa",
  companyId: "ing-ag",
  companyType: "planner",
  isAdmin: true,
};
const planner: Member = {
  userId: "u-p",
  companyId: "ing-ag",
  companyType: "planner",
  isAdmin: false,
};
const otherPlanner: Member = {
  userId: "u-op",
  companyId: "plan-gmbh",
  companyType: "planner",
  isAdmin: false,
};
const contractor: Member = {
  userId: "u-c",
  companyId: "ga-bau",
  companyType: "contractor",
  isAdmin: false,
};

describe("Rolle aus Firmentyp und Admin-Flag (Pflichtenheft 2.3)", () => {
  test("Admin einer Firma hat die Admin-Rolle ihres Firmentyps", () => {
    expect(memberRole("owner", true)).toBe("tenant-admin");
    expect(memberRole("owner", false)).toBe("owner");
    expect(memberRole("planner", true)).toBe("planner-admin");
    expect(memberRole("planner", false)).toBe("planner");
    expect(memberRole("contractor", true)).toBe("contractor-admin");
    expect(memberRole("contractor", false)).toBe("contractor");
  });
});

describe("Rolle im Projekt (FA-104)", () => {
  test("Bauherr/MTE und Mandanten-Admin gelten für alle Projekte, ohne Zuweisung", () => {
    expect(projectRole(mte, undefined)).toBe("owner");
    expect(projectRole(mteAdmin, undefined)).toBe("tenant-admin");
  });

  test("Planer und Unternehmer haben nur in zugewiesenen Projekten Rechte", () => {
    expect(projectRole(planner, undefined)).toBeUndefined();
    expect(projectRole(planner, "edit")).toBe("planner");
    expect(projectRole(plannerAdmin, "edit")).toBe("planner-admin");
    expect(projectRole(contractor, "edit")).toBe("contractor");
  });

  test("Lesezugriff gilt für jede Firma, die so zugewiesen ist", () => {
    expect(projectRole(contractor, "read-only")).toBe("read-only");
    expect(projectRole(plannerAdmin, "read-only")).toBe("read-only");
  });
});

describe("Benutzer und Firmen verwalten (FA-102, FA-105)", () => {
  test("nur der Mandanten-Admin verwaltet Mandant und Firmen", () => {
    expect(canManageTenant(mteAdmin)).toBe(true);
    expect(canManageTenant(mte)).toBe(false);
    expect(canManageCompanies(mteAdmin)).toBe(true);
    expect(canManageCompanies(plannerAdmin)).toBe(false);
  });

  test("Firmen-Admin verwaltet nur die Mitarbeitenden der eigenen Firma", () => {
    expect(canManageMember(plannerAdmin, { companyId: "ing-ag" })).toBe(true);
    expect(canManageMember(plannerAdmin, { companyId: "plan-gmbh" })).toBe(false);
    expect(canManageMember(planner, { companyId: "ing-ag" })).toBe(false);
  });

  test("Mandanten-Admin verwaltet die Mitarbeitenden aller Firmen", () => {
    expect(canManageMember(mteAdmin, { companyId: "plan-gmbh" })).toBe(true);
  });

  test("Bauherr/MTE ohne Admin-Rolle verwaltet keine Benutzer", () => {
    expect(canManageMember(mte, { companyId: "fzag" })).toBe(false);
  });
});

describe("Projekten zuweisen (Pflichtenheft 2.3)", () => {
  test("Planer-Admin weist eigene Mitarbeitende Projekten zu, in denen er selbst bearbeitet", () => {
    expect(canAssignToProject(plannerAdmin, "edit", planner)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  test("Planer-Admin ohne eigene Zuweisung im Projekt weist niemanden zu", () => {
    expect(canAssignToProject(plannerAdmin, undefined, planner)).toEqual({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(canAssignToProject(plannerAdmin, "read-only", planner)).toEqual({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });

  test("Planer-Admin weist keine Mitarbeitenden anderer Firmen zu", () => {
    expect(canAssignToProject(plannerAdmin, "edit", otherPlanner)).toEqual({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });

  test("Mandanten-Admin weist jede Firma jedem Projekt zu", () => {
    expect(canAssignToProject(mteAdmin, undefined, contractor)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  test("Bauherr-Mitarbeitende brauchen keine Zuweisung", () => {
    expect(canAssignToProject(mteAdmin, undefined, mte)).toEqual({
      ok: false,
      error: { code: "NOT_NEEDED" },
    });
  });
});
