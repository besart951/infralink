import { strToU8, zipSync } from "fflate";

/** Heutiges Datum in der Schweiz als «YYYY-MM-DD», für Dateinamen (Pflichtenheft 6.4). */
export function swissDay(date: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" }).format(date);
}

/** FA-824 · Identische Bytes für Arbeitsausgabe und Prüfstand. */
export function edeArchive(files: Readonly<Record<string, string>>) {
  return Buffer.from(
    zipSync(
      Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
      { mtime: new Date(2000, 0, 1) },
    ),
  );
}
