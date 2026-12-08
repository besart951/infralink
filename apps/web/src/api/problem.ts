import type { Finding } from "@infralink/domain";

/** Fehler der API im einheitlichen Format (ADR 0002), bereit für die Anzeige am Feld (Kapitel 7.3). */
export type ApiProblem = {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly findings: ReadonlyArray<Finding>;
};

function isFinding(value: unknown): value is Finding {
  return (
    typeof value === "object" &&
    value !== null &&
    "rule" in value &&
    typeof value.rule === "string" &&
    "message" in value &&
    typeof value.message === "string" &&
    "hint" in value &&
    typeof value.hint === "string" &&
    "target" in value &&
    typeof value.target === "object"
  );
}

function fallbackMessage(status: number): string {
  switch (status) {
    case 401:
      return "Bitte melden Sie sich an.";
    case 403:
      return "Dafür fehlen Ihnen die Rechte.";
    case 404:
      return "Nicht gefunden.";
    case 409:
      return "Der Datensatz wurde inzwischen geändert.";
    default:
      return "Der Server ist gerade nicht erreichbar. Bitte später erneut versuchen.";
  }
}

/** Liest den Fehlerkörper; unbekannte Formen werden zu einer verständlichen Meldung, nie zu einem Absturz. */
export function toProblem(status: number, body: unknown): ApiProblem {
  if (
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof body.code === "string" &&
    "message" in body &&
    typeof body.message === "string"
  ) {
    const findings =
      "findings" in body && Array.isArray(body.findings) ? body.findings.filter(isFinding) : [];
    return { status, code: body.code, message: body.message, findings };
  }
  return { status, code: "UNKNOWN", message: fallbackMessage(status), findings: [] };
}

/** Befunde pro Feld als Klartext mit Lösungshinweis, z. B. «PR-08: … Anlagecode 1000–9999». */
export function fieldErrors(problem: ApiProblem): ReadonlyMap<string, string> {
  const errors = new Map<string, string>();
  for (const finding of problem.findings) {
    const field = finding.target.field;
    if (field !== undefined && !errors.has(field)) {
      errors.set(field, `${finding.rule}: ${finding.message} ${finding.hint}`.trim());
    }
  }
  return errors;
}

/** Fehler, den eine Abfrage oder Mutation wirft, damit TanStack Query ihn als `error` liefert. */
export class ApiProblemError extends Error {
  readonly problem: ApiProblem;

  constructor(problem: ApiProblem) {
    super(problem.message);
    this.name = "ApiProblemError";
    this.problem = problem;
  }
}

/** Fehler einer Abfrage als `ApiProblem`, sonst `undefined` (z. B. Netzfehler). */
export function problemOf(error: unknown): ApiProblem | undefined {
  if (typeof error !== "object" || error === null || !("problem" in error)) {
    return undefined;
  }
  const problem = error.problem;
  if (
    typeof problem === "object" &&
    problem !== null &&
    "status" in problem &&
    typeof problem.status === "number" &&
    "code" in problem &&
    typeof problem.code === "string" &&
    "message" in problem &&
    typeof problem.message === "string" &&
    "findings" in problem &&
    Array.isArray(problem.findings)
  ) {
    return {
      status: problem.status,
      code: problem.code,
      message: problem.message,
      findings: problem.findings.filter(isFinding),
    };
  }
  return undefined;
}
