import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";

/** Höchstlänge der Description (PR-03). */
export const DESCRIPTION_MAX_LENGTH = 250;

export type DescriptionParts = {
  /** Text Anlageteil + Apparat aus B4, z. B. «Raum Ventil». */
  readonly systemPartApparatusText: string;
  /** Text-Individuell des Feldgeräts, pro Objekt überschreibbar (FA-505). */
  readonly textIndividual?: string;
  /** Text-Fix aus der Vorlage, pro Objekt überschreibbar (FA-506). */
  readonly textFix?: string;
};

export type DescriptionError =
  | { readonly code: "PR-03"; readonly reason: "too-long"; readonly length: number }
  | { readonly code: "PR-03"; readonly reason: "line-break" };

/**
 * Text-Individuell eines Objekts: der eigene Wert, falls überschrieben, sonst der des Feldgeräts (FA-505).
 * Ein leerer String am Objekt überschreibt bewusst mit «kein Text».
 */
export function resolveTextIndividual(
  device: string | undefined,
  objectOverride: string | undefined,
): string {
  return objectOverride ?? device ?? "";
}

/**
 * Description = Text Anlageteil + Apparat, Text-Individuell, Text-Fix, durch Leerzeichen getrennt;
 * leere Teile entfallen. Höchstens 250 Zeichen, keine Zeilenumbrüche (Pflichtenheft 3.4, PR-03).
 */
export function composeDescription(parts: DescriptionParts): Result<string, DescriptionError> {
  const pieces = [parts.systemPartApparatusText, parts.textIndividual ?? "", parts.textFix ?? ""];
  if (pieces.some((piece) => /[\r\n]/.test(piece))) {
    return err({ code: "PR-03", reason: "line-break" });
  }
  const description = pieces
    .flatMap((piece) => {
      const trimmed = piece.trim();
      return trimmed === "" ? [] : [trimmed];
    })
    .join(" ");
  if (description.length > DESCRIPTION_MAX_LENGTH) {
    return err({ code: "PR-03", reason: "too-long", length: description.length });
  }
  return ok(description);
}
