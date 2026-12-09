/** Feld für CSV mit Semikolon; Formeln werden entschärft, damit Excel nichts ausführt. */
export function csvCell(value: string | number | boolean | null): string {
  if (value === null) {
    return "";
  }
  if (typeof value !== "string") {
    return typeof value === "boolean" ? (value ? "ja" : "nein") : String(value);
  }
  // Alles, was Excel als Formel lesen könnte, ausser reinen Zahlen wie «-5» (OWASP CSV Injection).
  const formula = /^[=+\-@\t\r]/.test(value) && !/^[-+]?\d+([.,]\d+)?$/.test(value);
  const safe = formula ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
