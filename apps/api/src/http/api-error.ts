import type { Finding } from "@infralink/domain";
import { HttpException } from "@nestjs/common";

/**
 * Einheitliches Fehlerobjekt der API (ADR 0002): HTTP-Status, maschinenlesbarer Code (z. B. `PR-01`,
 * `VERSION_CONFLICT`, `VALIDATION`), Klartext und bei Prüfregeln die Befunde.
 */
export type ApiErrorBody = {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  readonly findings?: ReadonlyArray<Finding>;
};

/**
 * Übersetzt einen erwartbaren Fachfehler (Result) in eine HTTP-Antwort. Services liefern `Result`; nur
 * Controller werfen, und nur über diese Funktion (AGENTS.md).
 */
export function apiError(
  statusCode: number,
  code: string,
  message: string,
  findings?: ReadonlyArray<Finding>,
): HttpException {
  const body: ApiErrorBody =
    findings === undefined
      ? { statusCode, code, message }
      : { statusCode, code, message, findings };
  return new HttpException(body, statusCode);
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    "statusCode" in value &&
    typeof value.statusCode === "number" &&
    "code" in value &&
    typeof value.code === "string" &&
    "message" in value &&
    typeof value.message === "string"
  );
}
