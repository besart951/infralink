/** Kapitel 7.2 und 7.5. Fehlermeldungen und Stacktraces können SQL-Parameter, URLs oder Adressen enthalten. */
export function errorCategory(cause: unknown): string {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    switch (cause.code) {
      case "ECONNREFUSED":
      case "ECONNRESET":
      case "ENOTFOUND":
      case "ETIMEDOUT":
      case "EPIPE":
      case "EAUTH":
      case "23505":
      case "42501":
      case "53300":
      case "57014":
        return cause.code;
    }
  }
  if (cause instanceof TypeError) {
    return "TypeError";
  }
  if (cause instanceof RangeError) {
    return "RangeError";
  }
  return "INTERNAL";
}
