import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { CompanyType, Role, ProjectStatus } from "./values.ts";
import { assertNever } from "./values.ts";

/**
 * Wer darf was in welchem Projekt (Pflichtenheft 2.3, FA-102, FA-104, FA-105).
 * Ein Benutzerkonto kann bei mehreren Mandanten mitarbeiten; Firma und Rollen gelten pro Mandant.
 * Mandanten-Admin und Bauherr/MTE gelten für alle Projekte, alle anderen nur für zugewiesene Projekte.
 */

export const PROJECT_ACCESS = ["edit", "read-only"] as const;
/** Zuweisung zu einem Projekt: mit den Rechten der eigenen Rolle oder nur lesend. */
export type ProjectAccess = (typeof PROJECT_ACCESS)[number];

/** FA-820, FA-821 · Freigegebener Projektzugriff für Bearbeitende am offenen Projekt. */
export function activeProjectAccess(status: ProjectStatus, access: ProjectAccess | undefined) {
  return status === "open" && access === "edit";
}

/** FA-822 · Nur die Bauherrschaft kann eine vorhandene Prüfbasis vor der Abnahme freigeben. */
export function canApproveCriteria(view: {
  readonly owner: boolean;
  readonly accepted: boolean;
  readonly previewId: string | null;
}): boolean {
  return view.owner && !view.accepted && view.previewId !== null;
}

/** Mitgliedschaft eines Benutzers in einem Mandanten über seine Firma. */
export type Member = {
  readonly userId: string;
  readonly companyId: string;
  readonly companyType: CompanyType;
  readonly isAdmin: boolean;
};

/** Rolle aus Firmentyp und Admin-Flag; Admin-Rollen erben die Rechte der Mitarbeitenden (FA-105). */
export function memberRole(companyType: CompanyType, isAdmin: boolean): Role {
  switch (companyType) {
    case "owner":
      return isAdmin ? "tenant-admin" : "owner";
    case "planner":
      return isAdmin ? "planner-admin" : "planner";
    case "contractor":
      return isAdmin ? "contractor-admin" : "contractor";
    default:
      return assertNever(companyType);
  }
}

/** Bauherr-Rollen gelten mandantenweit, ohne Zuweisung zum Projekt. */
function isTenantWide(member: Member): boolean {
  return member.companyType === "owner";
}

/** Rolle im Projekt oder `undefined`, wenn der Benutzer dort keine Rechte hat (FA-104). */
export function projectRole(member: Member, access: ProjectAccess | undefined): Role | undefined {
  if (isTenantWide(member)) {
    return memberRole(member.companyType, member.isAdmin);
  }
  switch (access) {
    case undefined:
      return undefined;
    case "read-only":
      return "read-only";
    case "edit":
      return memberRole(member.companyType, member.isAdmin);
    default:
      return assertNever(access);
  }
}

function isTenantAdmin(member: Member): boolean {
  return member.companyType === "owner" && member.isAdmin;
}

/** Mandanteneinstellungen und Namensschema ändern. */
export function canManageTenant(actor: Member): boolean {
  return isTenantAdmin(actor);
}

/** Firmen anlegen und ändern. */
export function canManageCompanies(actor: Member): boolean {
  return isTenantAdmin(actor);
}

/**
 * Mitarbeitende einer Firma einladen oder entfernen (FA-102). Der Mandanten-Admin verwaltet alle; ein Firmen-Admin
 * nur Mitarbeitende ohne Admin-Rolle der eigenen Firma (geklärt am 8.12.2026).
 */
export function canManageMember(
  actor: Member,
  target: { readonly companyId: string; readonly isAdmin: boolean },
): boolean {
  if (isTenantAdmin(actor)) {
    return true;
  }
  return actor.isAdmin && actor.companyId === target.companyId && !target.isAdmin;
}

/** Admin-Rollen vergibt und entzieht nur der Mandanten-Admin (geklärt am 8.12.2026). */
export function canGrantAdmin(actor: Member): boolean {
  return isTenantAdmin(actor);
}

export type AssignError = { readonly code: "FORBIDDEN" } | { readonly code: "NOT_NEEDED" };

/**
 * Einen Benutzer einem Projekt zuweisen. Der Mandanten-Admin weist jeden zu; ein Firmen-Admin nur
 * Mitarbeitende der eigenen Firma und nur in Projekten, in denen er selbst bearbeiten darf.
 */
export function canAssignToProject(
  actor: Member,
  actorAccess: ProjectAccess | undefined,
  target: Member,
): Result<undefined, AssignError> {
  if (isTenantWide(target)) {
    return err({ code: "NOT_NEEDED" });
  }
  if (isTenantAdmin(actor)) {
    return ok(undefined);
  }
  const allowed = actor.isAdmin && actor.companyId === target.companyId && actorAccess === "edit";
  return allowed ? ok(undefined) : err({ code: "FORBIDDEN" });
}
