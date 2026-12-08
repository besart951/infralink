/** Klassennamen zusammensetzen; leere Werte fallen weg. */
export function cx(...names: ReadonlyArray<string | false | null | undefined>): string {
  return names.filter((name) => typeof name === "string" && name !== "").join(" ");
}
