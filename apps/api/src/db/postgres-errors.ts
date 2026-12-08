const UNIQUE_VIOLATION = "23505";

/** PostgreSQL-Fehlercode und Constraint aus der `cause`-Kette (Drizzle verpackt Treiberfehler). */
function postgresError(error: unknown, code: string): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    if ("code" in current && current.code === code) {
      return "constraint" in current && typeof current.constraint === "string"
        ? current.constraint
        : code;
    }
    current = current.cause;
  }
  return undefined;
}

export function uniqueConstraint(error: unknown): string | undefined {
  return postgresError(error, UNIQUE_VIOLATION);
}
