import { ApiProblemError, problemOf, toProblem } from "../../api/problem.ts";

/** Meldung für Formular und Toast: Klartext vom Server oder Hinweis auf die Verbindung. */
export function failureText(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/** Antworten ohne Inhalt (204): nur der Status zählt. */
export function expectOk(outcome: { readonly response: Response; readonly error?: unknown }): void {
  if (!outcome.response.ok) {
    throw problemFrom(outcome);
  }
}

function problemFrom(outcome: { readonly response: Response; readonly error?: unknown }) {
  return new ApiProblemError(toProblem(outcome.response.status, outcome.error));
}

/** Anlageart-Bereich wie im Katalog, z. B. «4211–4299». */
export function rangeLabel(entry: { readonly from: number; readonly to: number }): string {
  return entry.from === entry.to ? String(entry.from) : `${entry.from}–${entry.to}`;
}

export function dateLabel(iso: string | null): string {
  return iso === null ? "–" : new Date(iso).toLocaleDateString("de-CH");
}
