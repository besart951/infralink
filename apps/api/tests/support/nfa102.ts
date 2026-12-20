import { expect } from "vite-plus/test";

/** Nur feste Messnamen und Laufzeiten ausgeben, keine Anfragedaten. */
export function checkObjectTimes(
  suite: "T-11" | "Feldgeräte",
  runs: Readonly<Record<string, { readonly ms: number }>>,
) {
  const entries = Object.entries(runs);
  process.stdout.write(
    "NFA-102 (ms) " +
      suite +
      " " +
      entries.map(([name, run]) => name + "=" + run.ms.toFixed(1)).join(" ") +
      "\n",
  );
  for (const [name, run] of entries) {
    expect(run.ms, "NFA-102 " + name + " (ms)").toBeLessThan(1000);
  }
}
