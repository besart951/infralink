/** Feld für CSV mit Semikolon; Formeln werden entschärft, damit Excel nichts ausführt. */
export function csvCell(value: string | number | boolean | null): string {
  if (value === null) {
    return "";
  }
  if (typeof value !== "string") {
    return typeof value === "boolean" ? (value ? "ja" : "nein") : String(value);
  }
  const safe = safeCsvText(value);
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Inhalt der CSV-Zelle vor dem Zitieren. Auch für das Soll des GMS-Abgleichs. */
export function safeCsvText(value: string) {
  // Alles, was Excel als Formel lesen könnte, ausser reinen Zahlen wie «-5» (OWASP CSV Injection).
  // Ausgenommen sind auch die Füllzeichen der Vorlage: «-» und «-; -; …» (Pflichtenheft 6.4, 6.5).
  const formula =
    /^[=+\-@\t\r]/.test(value) &&
    !/^[-+]?\d+([.,]\d+)?$/.test(value) &&
    !/^-(?:;\s*-)*$/.test(value);
  return formula ? "'" + value : value;
}
