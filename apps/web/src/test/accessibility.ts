import axe from "axe-core";
import { expect } from "vite-plus/test";

/**
 * Automatische Prüfung nach WCAG 2.1 AA mit axe-core (Kapitel 7.3). jsdom berechnet keine Farben; Kontraste sind
 * im Design System nachgewiesen (README) und werden im Browser geprüft.
 */
export async function expectAccessible(container: Element): Promise<void> {
  const result = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  const violations = result.violations.map((violation) => `${violation.id}: ${violation.help}`);
  expect(violations).toEqual([]);
}
