import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";

/** IWS-Code einer Gebäudegruppe, z. B. B15 (Pflichtenheft 3.4). */
export type IwsCode = {
  readonly letter: string;
  readonly number: number;
};

export type IwsSegmentError =
  | { readonly code: "IWS_LETTER_INVALID"; readonly letter: string }
  | { readonly code: "IWS_NUMBER_OUT_OF_RANGE"; readonly number: number };

/**
 * Stellen 1–4 des Object Name: IWS-Buchstabe + dreistellige IWS-Nummer.
 * B15 → B015 (Nummerierungskatalog Elektro 1.2, Pflichtenheft 3.4).
 */
export function formatIwsSegment(iws: IwsCode): Result<string, IwsSegmentError> {
  if (!/^[A-Z]$/.test(iws.letter)) {
    return err({ code: "IWS_LETTER_INVALID", letter: iws.letter });
  }
  if (!Number.isInteger(iws.number) || iws.number < 1 || iws.number > 999) {
    return err({ code: "IWS_NUMBER_OUT_OF_RANGE", number: iws.number });
  }
  return ok(`${iws.letter}${String(iws.number).padStart(3, "0")}`);
}
