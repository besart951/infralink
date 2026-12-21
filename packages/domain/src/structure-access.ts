import type { Member, ProjectAccess } from "./access.ts";
import type { IwsCode } from "./model.ts";
import type { NameError, NameSegment, NamingScheme } from "./naming.ts";
import { formatIwsSegment, parseObjectName } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import { projectRole } from "./access.ts";
import { canEdit } from "./workflow.ts";
import type { ControllerStatus, ProjectPhase } from "./values.ts";
import { assertNever } from "./values.ts";

/**
 * Wer sieht und pflegt die Struktur (Pflichtenheft 2.3, FA-104, FA-302). Bauherr/MTE und Mandanten-Admin sehen und
 * bearbeiten alles; Planer sehen die Schaltschränke ihrer Projekte und bearbeiten sie in Phase 3; Unternehmer und
 * Lesezugriff sehen sie nur.
 */

export const PROJECT_STATUSES = ["open", "closed"] as const;
/** Ein Projekt ist aktiv, bis es abgeschlossen wird (FA-304, geklärt am 8.12.2026). */
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Ein Projekt, in dem der Schaltschrank liegt, aus Sicht des anfragenden Kontos. */
export type CabinetAssignment = {
  readonly projectStatus: ProjectStatus;
  readonly phase: ProjectPhase;
  /** Zuweisung des Kontos zu diesem Projekt; `undefined` ohne Zuweisung. */
  readonly access: ProjectAccess | undefined;
};

function isOwner(member: Member): boolean {
  return member.companyType === "owner";
}

/** Gebäudegruppen und IWS-Codes pflegen (FA-201). */
export function canEditMasterData(member: Member): boolean {
  return isOwner(member);
}

/** Kataloge pflegen, Mastervorlage importieren, veröffentlichen, B4-Anträge entscheiden (FA-403, FA-407). */
export function canManageCatalog(member: Member): boolean {
  return isOwner(member);
}

/** B4-Anträge stellen Planer und Bauherr (FA-406); Unternehmer arbeiten in Phase 5 ohne neue Kombinationen. */
export function canRequestB4(member: Member): boolean {
  return member.companyType !== "contractor";
}

/** Projekte anlegen, Schaltschränke zuweisen, abschliessen (FA-301, FA-302). */
export function canManageProjects(member: Member): boolean {
  return isOwner(member);
}

export function canViewCabinet(
  member: Member,
  assignments: ReadonlyArray<CabinetAssignment>,
): boolean {
  return isOwner(member) || assignments.some((assignment) => assignment.access !== undefined);
}

/** Schaltschrank, Anlagen, Räume, Controller und MS/TP-Geräte anlegen und ändern. */
export function canEditStructure(
  member: Member,
  assignments: ReadonlyArray<CabinetAssignment>,
): boolean {
  switch (member.companyType) {
    case "owner":
      return true;
    case "planner":
      return assignments.some(
        (assignment) =>
          assignment.projectStatus === "open" &&
          assignment.phase === "phase-3" &&
          assignment.access === "edit",
      );
    case "contractor":
      return false;
    default:
      return assertNever(member.companyType);
  }
}

/** FA-207–209: Der B-PAT gehört in Phase 5 zu den Ausführungsdaten. Die Struktur bleibt separat geschützt. */
export function controllerPermissions(
  member: Member,
  assignments: ReadonlyArray<CabinetAssignment>,
  status: ControllerStatus,
): { readonly canEditHeader: boolean; readonly canEditStructure: boolean } {
  const open = assignments.find(
    (entry) => entry.projectStatus === "open" && entry.access === "edit",
  );
  const role = projectRole(member, open?.access);
  const structure =
    role !== undefined &&
    canEditStructure(member, assignments) &&
    canEdit(role, status, "structure");
  return {
    canEditStructure: structure,
    canEditHeader:
      structure ||
      (role !== undefined && open?.phase === "phase-5" && canEdit(role, status, "execution-data")),
  };
}

export type NameChange = { readonly iws?: IwsCode; readonly plant?: number };

function replacement(
  segment: NameSegment,
  change: NameChange,
): Result<string | undefined, NameError> {
  switch (segment) {
    case "iws":
      return change.iws === undefined ? ok(undefined) : formatIwsSegment(change.iws);
    case "plant":
      return ok(change.plant === undefined ? undefined : String(change.plant));
    case "buildingGroup":
    case "gaDevice":
    case "deviceTag":
    case "object":
      return ok(undefined);
    default:
      return assertNever(segment);
  }
}

/**
 * Ersetzt in einem gespeicherten Object Name nur die geänderten Bausteine, z. B. IWS B15 → B16 oder Anlage
 * 2111 → 2112 (FA-201, FA-204). Ein Name, der nicht zum Schema passt, bleibt unverändert und meldet PR-02.
 */
export function renameObjectName(
  name: string,
  change: NameChange,
  scheme: NamingScheme,
): Result<string, NameError> {
  const parsed = parseObjectName(name, scheme);
  if (!parsed.ok) {
    return parsed;
  }
  const values = name.split(scheme.separator);
  for (const [index, segment] of scheme.segments.entries()) {
    const next = replacement(segment, change);
    if (!next.ok) {
      return err(next.error);
    }
    if (next.value !== undefined) {
      values[index] = next.value;
    }
  }
  return ok(values.join(scheme.separator));
}
