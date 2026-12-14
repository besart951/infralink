import { assertNever } from "../values.ts";

/** Befunde der Prüfregeln PR-01 bis PR-21 (Pflichtenheft Kapitel 5). */

export const RULE_IDS = [
  "PR-01",
  "PR-02",
  "PR-03",
  "PR-04",
  "PR-05",
  "PR-06",
  "PR-07",
  "PR-08",
  "PR-09",
  "PR-10",
  "PR-11",
  "PR-12",
  "PR-13",
  "PR-14",
  "PR-15",
  "PR-16",
  "PR-17",
  "PR-18",
  "PR-19",
  "PR-20",
  "PR-21",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

/**
 * Wirkung eines Befunds:
 * - blocks-save: Speichern nicht möglich
 * - blocks-submit: Einreichen in jeder Phase nicht möglich
 * - blocks-submit-phase-3 / blocks-submit-phase-5: Einreichen der jeweiligen Phase nicht möglich
 * - warning: sichtbar, blockiert nichts; Abweichungen bestätigt der Prüfer einzeln
 * - hint: Hinweis, z. B. Update-Vorschlag
 */
export const SEVERITIES = [
  "blocks-save",
  "blocks-submit",
  "blocks-submit-phase-3",
  "blocks-submit-phase-5",
  "warning",
  "hint",
] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Worauf sich ein Befund bezieht; die Oberfläche zeigt ihn am betroffenen Feld. */
export type FindingTarget = {
  readonly controller?: string;
  readonly fieldDevice?: string;
  readonly objectName?: string;
  readonly cabinet?: string;
  readonly plant?: string;
  readonly field?: string;
};

export type Finding = {
  readonly rule: RuleId;
  readonly severity: Severity;
  /** Klartext für die Oberfläche (de-CH). */
  readonly message: string;
  /** Lösungshinweis (Pflichtenheft 7.3). */
  readonly hint: string;
  readonly target: FindingTarget;
};

export const CHECK_ACTIONS = ["save", "submit-phase-3", "submit-phase-5"] as const;
export type CheckAction = (typeof CHECK_ACTIONS)[number];

function blocks(severity: Severity, action: CheckAction): boolean {
  switch (severity) {
    case "blocks-save":
      return true;
    case "blocks-submit":
      return action !== "save";
    case "blocks-submit-phase-3":
      return action === "submit-phase-3";
    case "blocks-submit-phase-5":
      return action === "submit-phase-5";
    case "warning":
    case "hint":
      return false;
    default:
      return assertNever(severity);
  }
}

/** FA-552: Fehler blockieren mindestens eine Aktion, unabhängig von der aktuellen Phase. */
export function isBlockingSeverity(severity: Severity): boolean {
  return CHECK_ACTIONS.some((action) => blocks(severity, action));
}

/** Befunde, die eine Aktion verhindern; Einreichen nur ohne blockierende Fehler (FA-702). */
export function blockingFindings(
  findings: ReadonlyArray<Finding>,
  action: CheckAction,
): ReadonlyArray<Finding> {
  return findings.filter((finding) => blocks(finding.severity, action));
}
