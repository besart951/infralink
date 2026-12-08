/** Fehler von PostgreSQL aus der `cause`-Kette (Drizzle verpackt Treiberfehler). */
type PostgresFailure = {
  readonly code: string;
  readonly constraint: string | undefined;
  readonly detail: string | undefined;
};

export function postgresFailure(error: unknown): PostgresFailure | undefined {
  let current: unknown = error;
  while (typeof current === "object" && current !== null) {
    if (
      "code" in current &&
      typeof current.code === "string" &&
      /^[0-9A-Z]{5}$/.test(current.code)
    ) {
      return {
        code: current.code,
        constraint:
          "constraint" in current && typeof current.constraint === "string"
            ? current.constraint
            : undefined,
        detail:
          "detail" in current && typeof current.detail === "string" ? current.detail : undefined,
      };
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

export function uniqueConstraint(error: unknown): string | undefined {
  const failure = postgresFailure(error);
  return failure?.code === "23505" ? (failure.constraint ?? "unique") : undefined;
}
