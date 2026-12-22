import type { B4Combination } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";

/**
 * B4-Kombinationen aus «Abgleich_Hierarchie B4»: welche Anlageteil + Apparat in welchem Anlageart-Bereich
 * zulässig sind (PR-06). Auslaufende Einträge gelten für bestehende Geräte, sind für neue aber nicht wählbar
 * (FA-404, PR-07).
 */

const ROOM_OR_ZONE = /^([RZ])(?:0[1-9]|[1-9]\d)$/;

/** FA-210 · RNN und ZNN sind Muster. Konkrete Geräte brauchen eine Nummer von 01 bis 99. */
export function isInvalidRoomCode(systemPart: string): boolean {
  return /^[RZ](?:\d+|NN)$/.test(systemPart) && !isRoomOrZone(systemPart);
}

/**
 * B4 führt Räume und Zonen stellvertretend als R01 bzw. Z01: R03Vtl ist zulässig, wenn R01Vtl es ist.
 */
export function canonicalSystemPart(systemPart: string): string {
  const match = ROOM_OR_ZONE.exec(systemPart);
  return match?.[1] === undefined ? systemPart : `${match[1]}01`;
}

/** FA-411: B4 kennt RNN und ZNN als Muster. Konkrete Nummern bleiben auf 01–99 beschränkt. */
export function b4RequestPart(input: string): string | undefined {
  const part = input.replace(/^([RZ])NN$/, "$101");
  return isInvalidRoomCode(part) ? undefined : canonicalSystemPart(part);
}

/** Ist das Anlageteil ein Raum oder eine Zone (Rnn/Znn)? Dann braucht das Feldgerät eine Raum-Nr. (PR-16). */
export function isRoomOrZone(systemPart: string): boolean {
  return ROOM_OR_ZONE.test(systemPart);
}

function matches(
  combination: B4Combination,
  plantCode: number,
  systemPart: string,
  apparatus: string,
): boolean {
  return (
    !isInvalidRoomCode(systemPart) &&
    plantCode >= combination.plantCodeRange.from &&
    plantCode <= combination.plantCodeRange.to &&
    combination.systemPart === canonicalSystemPart(systemPart) &&
    combination.apparatus === apparatus
  );
}

export type B4Error = {
  readonly code: "PR-06";
  readonly plantCode: number;
  readonly systemPart: string;
  readonly apparatus: string;
};

/** Sucht die Kombination für eine Anlage. Fehlt sie, ist das ein Verstoss gegen PR-06 (B4-Antrag möglich). */
export function findB4Combination(
  combinations: ReadonlyArray<B4Combination>,
  plantCode: number,
  systemPart: string,
  apparatus: string,
): Result<B4Combination, B4Error> {
  const found = combinations.find((combination) =>
    matches(combination, plantCode, systemPart, apparatus),
  );
  return found === undefined ? err({ code: "PR-06", plantCode, systemPart, apparatus }) : ok(found);
}

/** Aktive Kombinationen für eine Anlage; Grundlage der stufenweisen Auswahl beim Anlegen (FA-501). */
function activeFor(
  combinations: ReadonlyArray<B4Combination>,
  plantCode: number,
): ReadonlyArray<B4Combination> {
  return combinations.filter(
    (combination) =>
      combination.status === "active" &&
      !isInvalidRoomCode(combination.systemPart) &&
      plantCode >= combination.plantCodeRange.from &&
      plantCode <= combination.plantCodeRange.to,
  );
}

/** Wählbare Anlageteile für ein neues Feldgerät in einer Anlage, ohne auslaufende (FA-501, FA-404). */
export function selectableSystemParts(
  combinations: ReadonlyArray<B4Combination>,
  plantCode: number,
): ReadonlyArray<string> {
  return [
    ...new Set(activeFor(combinations, plantCode).map((combination) => combination.systemPart)),
  ];
}

/** Wählbare Apparate zu Anlage und Anlageteil (FA-501). Räume werden auf R01/Z01 abgebildet. */
export function selectableApparatus(
  combinations: ReadonlyArray<B4Combination>,
  plantCode: number,
  systemPart: string,
): ReadonlyArray<string> {
  const canonical = canonicalSystemPart(systemPart);
  return [
    ...new Set(
      activeFor(combinations, plantCode).flatMap((combination) =>
        combination.systemPart === canonical ? [combination.apparatus] : [],
      ),
    ),
  ];
}
