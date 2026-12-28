import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { ControllerStatus, ProjectPhase, ProjectStatus, Role } from "./values.ts";
import { assertNever } from "./values.ts";

/** Statusübergänge pro SPS-Controller und Rechte nach Rolle und Phase (Pflichtenheft 2.3, 2.4). */

export const CONTROLLER_ACTIONS = [
  "submit-phase-3",
  "release-phase-3",
  "reject-phase-3",
  "start-execution",
  "submit-phase-5",
  "accept",
  "reject-phase-5",
  "reopen-to-draft",
  "reopen-to-execution",
] as const;
export type ControllerAction = (typeof CONTROLLER_ACTIONS)[number];

/** Rechte-Gruppe einer Rolle; Admin-Rollen erben die Rechte der Mitarbeitenden ihrer Firma (FA-105). */
type RoleGroup = "owner" | "planner" | "contractor" | "read-only";

function groupOf(role: Role): RoleGroup {
  switch (role) {
    case "tenant-admin":
    case "owner":
      return "owner";
    case "planner-admin":
    case "planner":
      return "planner";
    case "contractor-admin":
    case "contractor":
      return "contractor";
    case "read-only":
      return "read-only";
    default:
      return assertNever(role);
  }
}

type Transition = {
  readonly from: ReadonlyArray<ControllerStatus>;
  readonly to: ControllerStatus;
  readonly by: ReadonlyArray<RoleGroup>;
};

function transitionOf(action: ControllerAction): Transition {
  switch (action) {
    case "submit-phase-3":
      return { from: ["draft"], to: "review-phase-3", by: ["planner", "owner"] };
    case "release-phase-3":
      return { from: ["review-phase-3"], to: "released-phase-3", by: ["owner"] };
    case "reject-phase-3":
      return { from: ["review-phase-3"], to: "draft", by: ["owner"] };
    case "start-execution":
      return { from: ["released-phase-3"], to: "execution-phase-5", by: ["owner"] };
    case "submit-phase-5":
      return { from: ["execution-phase-5"], to: "review-phase-5", by: ["contractor", "owner"] };
    case "accept":
      return { from: ["review-phase-5"], to: "accepted", by: ["owner"] };
    case "reject-phase-5":
      return { from: ["review-phase-5"], to: "execution-phase-5", by: ["owner"] };
    case "reopen-to-draft":
      // Revision öffnen: auch eine Freigabe Phase 3 lässt sich zurücknehmen (Pflichtenheft 2.4).
      return { from: ["accepted", "released-phase-3"], to: "draft", by: ["owner"] };
    case "reopen-to-execution":
      return { from: ["accepted"], to: "execution-phase-5", by: ["owner"] };
    default:
      return assertNever(action);
  }
}

export type TransitionError =
  | {
      readonly code: "INVALID_TRANSITION";
      readonly action: ControllerAction;
      readonly status: ControllerStatus;
    }
  | { readonly code: "FORBIDDEN"; readonly action: ControllerAction; readonly role: Role };

/**
 * Neuer Status nach einer Aktion, falls Status und Rolle sie erlauben (FA-701).
 * Ob blockierende Prüffehler das Einreichen verhindern (FA-702), prüft der Aufrufer mit den Prüfregeln.
 */
export function applyControllerAction(
  status: ControllerStatus,
  action: ControllerAction,
  role: Role,
): Result<ControllerStatus, TransitionError> {
  const transition = transitionOf(action);
  if (!transition.from.includes(status)) {
    return err({ code: "INVALID_TRANSITION", action, status });
  }
  if (!transition.by.includes(groupOf(role))) {
    return err({ code: "FORBIDDEN", action, role });
  }
  return ok(transition.to);
}

/** Aktionen, die eine Rolle im aktuellen Status ausführen darf; für Knöpfe in der Oberfläche. */
export function availableActions(
  status: ControllerStatus,
  role: Role,
): ReadonlyArray<ControllerAction> {
  return CONTROLLER_ACTIONS.filter((action) => applyControllerAction(status, action, role).ok);
}

/** Abweichungen bestätigt nur die Bauherrschaft, und nur während einer Prüfung (PR-18, Pflichtenheft 2.4). */
export function mayConfirmDeviations(status: ControllerStatus, role: Role): boolean {
  return groupOf(role) === "owner" && (status === "review-phase-3" || status === "review-phase-5");
}

/**
 * Das Audit-Log sieht die Bauherrschaft; Planer und Unternehmer nur mit Schreibberechtigung am Controller, reine
 * Leserechte nicht (Pflichtenheft 7.2, geklärt am 9.12.2026). Ohne Zugriff auf den Controller gibt es keine Rolle.
 */
export function mayReadHistory(role: Role): boolean {
  return groupOf(role) !== "read-only";
}

/** Kommentieren und Kommentare erledigen dürfen alle mit Schreibrolle (FA-705). */
export function mayComment(role: Role): boolean {
  return groupOf(role) !== "read-only";
}

/** Was bearbeitet wird; bestimmt zusammen mit Rolle und Status das Recht (Pflichtenheft 2.3). */
export const EDIT_SCOPES = ["structure", "p-object", "u-object", "execution-data"] as const;
/**
 * - structure: Feldgeräte anlegen, ändern, löschen
 * - p-object / u-object: BACnet-Objekte mit Zuständigkeit Planer bzw. Unternehmer
 * - execution-data: Spezifikation, BMK, B-PAT-Felder, Platzhalterwerte, Bemerkungen
 */
export type EditScope = (typeof EDIT_SCOPES)[number];

/** Was Planer im Entwurf bearbeiten; neue Bereiche müssen hier bewusst entschieden werden. */
function plannerMayEdit(scope: EditScope): boolean {
  switch (scope) {
    case "structure":
    case "p-object":
    case "u-object":
      return true;
    case "execution-data":
      return false;
    default:
      return assertNever(scope);
  }
}

/** Freigegebene, abgenommene und in Prüfung befindliche Stände sind für alle gesperrt (Pflichtenheft 2.4). */
export function isLocked(status: ControllerStatus): boolean {
  switch (status) {
    case "draft":
    case "execution-phase-5":
      return false;
    case "review-phase-3":
    case "released-phase-3":
    case "review-phase-5":
    case "accepted":
      return true;
    default:
      return assertNever(status);
  }
}

/**
 * Darf eine Rolle im aktuellen Status diesen Bereich bearbeiten? Gilt serverseitig bei jedem Zugriff (FA-104).
 * Planer bearbeiten im Entwurf Struktur, P- und U-Objekte; in Phase 5 sind sie nur lesend (T-07).
 * Unternehmer bearbeiten in der Ausführung U-Objekte und Ausführungsdaten.
 * Bauherr/MTE bearbeitet alles, solange der Stand nicht gesperrt ist.
 */
export function canEdit(role: Role, status: ControllerStatus, scope: EditScope): boolean {
  if (isLocked(status)) {
    return false;
  }
  const group = groupOf(role);
  switch (group) {
    case "owner":
      return true;
    case "planner":
      return status === "draft" && plannerMayEdit(scope);
    case "contractor":
      return status === "execution-phase-5" && (scope === "u-object" || scope === "execution-data");
    case "read-only":
      return false;
    default:
      return assertNever(group);
  }
}

/**
 * Projektvorlagen anlegen und ändern (FA-409 bis FA-412): Bauherr/MTE immer, Planer in Phase 3, Unternehmer in
 * Phase 5, nur in offenen Projekten. Lesezugriff nie (ADR 0006).
 */
export function mayEditProjectTemplates(
  role: Role,
  phase: ProjectPhase,
  projectStatus: ProjectStatus,
): boolean {
  if (projectStatus !== "open") {
    return false;
  }
  const group = groupOf(role);
  switch (group) {
    case "owner":
      return true;
    case "planner":
      return phase === "phase-3";
    case "contractor":
      return phase === "phase-5";
    case "read-only":
      return false;
    default:
      return assertNever(group);
  }
}

/** Projektvorlagen bestätigt nur Bauherr/MTE (PR-18, geklärt am 9.12.2026). */
export function mayConfirmProjectTemplates(role: Role): boolean {
  return groupOf(role) === "owner";
}

/** FA-824 · Eine Lieferung verändert den SPS-Stand nicht. Nur MTE darf freigeben. */
export function edeRights(role: Role, status: ControllerStatus) {
  const release = groupOf(role) === "owner";
  return {
    release,
    prepare:
      release || canEdit(role, status, "structure") || canEdit(role, status, "execution-data"),
  };
}
