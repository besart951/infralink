import type { PlantCodeRange } from "./model.ts";
import { formatGaDevice } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { RoomKind } from "./values.ts";

/** Nummernvorschläge nach Pflichtenheft 3.3. Alle Vorschläge sind änderbar; Eindeutigkeit prüfen die Prüfregeln. */

export type NumberingError = { readonly code: "NO_FREE_NUMBER"; readonly scope: string };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Höchster vorhandener Wert + 1; ist das Maximum belegt, die kleinste Lücke.
 * So bleiben Nummern fortlaufend, ohne dass ein voller Bereich blockiert.
 */
function nextAfterHighest(
  existing: Iterable<number>,
  min: number,
  max: number,
  scope: string,
  allowed: (value: number) => boolean = () => true,
): Result<number, NumberingError> {
  const used = new Set(existing);
  let highest = min - 1;
  for (const value of used) {
    if (value > highest) {
      highest = value;
    }
  }
  for (let value = Math.max(highest + 1, min); value <= max; value += 1) {
    if (allowed(value) && !used.has(value)) {
      return ok(value);
    }
  }
  for (let value = min; value <= max; value += 1) {
    if (allowed(value) && !used.has(value)) {
      return ok(value);
    }
  }
  return err({ code: "NO_FREE_NUMBER", scope });
}

/** Keine Stelle 0 (Nummerierungskatalog 3.1). */
function hasNoZeroDigit(value: number): boolean {
  return !String(value).includes("0");
}

/**
 * Nächste Anlage pro Gebäudegruppe und Anlageart: Laufnummer ohne 0 (Nummerierungskatalog 3.1). Anlagearten mit
 * 9 am Ende (19, 39, 59 …) sind Spezialfälle; das entscheidet die Wahl der Anlageart, nicht die Laufnummer.
 * Bestehende 1111 ergibt 1112 (FA-203).
 * @param plantType Anlageart, zweistellig, z. B. 11
 * @param existingCodes vorhandene Codes der Gebäudegruppe (Anlageart + Laufnummer), z. B. 1111
 */
export function suggestPlantCode(
  plantType: number,
  existingCodes: Iterable<number>,
  /** Teilbereich der Anlageart aus B4, z. B. 5411–5449 Abwasserhebeanlagen innerhalb von 54. */
  range?: PlantCodeRange,
): Result<number, NumberingError> {
  const scope = `Anlageart ${plantType}`;
  if (
    !Number.isInteger(plantType) ||
    plantType < 11 ||
    plantType > 99 ||
    !hasNoZeroDigit(plantType)
  ) {
    return err({ code: "NO_FREE_NUMBER", scope });
  }
  const runs = [...existingCodes].flatMap((code) =>
    Math.trunc(code / 100) === plantType ? [code % 100] : [],
  );
  const inRange = (value: number): boolean =>
    range === undefined ||
    (plantType * 100 + value >= range.from && plantType * 100 + value <= range.to);
  const run = nextAfterHighest(
    runs.filter(inRange),
    11,
    99,
    scope,
    (value) => hasNoZeroDigit(value) && inRange(value),
  );
  return run.ok ? ok(plantType * 100 + run.value) : run;
}

/** Nächster Medienschrank-Zusatz .01, .02 … für Anlageart 6500 (Pflichtenheft 3.3). */
export function suggestMediaCabinetSuffix(
  existingSuffixes: Iterable<number>,
): Result<number, NumberingError> {
  return nextAfterHighest(existingSuffixes, 1, 99, "Medienschrank");
}

/** Nächster Controller-Buchstabe, fortlaufend pro Schaltschrank. Bei A und B folgt C (FA-205). */
export function suggestControllerLetter(
  existingLetters: Iterable<string>,
  occupiedDeviceLetters: ReadonlySet<string> = new Set(),
): Result<string, NumberingError> {
  const indices = [...existingLetters].flatMap((letter) => {
    const index = LETTERS.indexOf(letter);
    return index >= 0 ? [index] : [];
  });
  const next = nextAfterHighest(
    indices,
    0,
    LETTERS.length - 1,
    "Controller im Schaltschrank",
    (index) => !occupiedDeviceLetters.has(LETTERS.charAt(index)),
  );
  return next.ok ? ok(LETTERS.charAt(next.value)) : next;
}

/**
 * FA-209. Die SPS belegt A. Auch importierte Geräte anderer Art belegen
 * ihren zweiten Buchstaben. Neue Geräte verwenden immer die Geräteart A.
 */
export function suggestMstpDevice(
  controller: string,
  usedLetters: Iterable<string>,
): { readonly letter: string; readonly gaDevice: string } | null {
  const next = suggestControllerLetter(["A", ...usedLetters]);
  if (!next.ok) {
    return null;
  }
  const ga = formatGaDevice(controller, next.value, "A");
  return ga.ok ? { letter: next.value, gaDevice: ga.value } : null;
}

/** Index eines Controller-Buchstabens: A = 0, B = 1 … */
export function controllerIndex(letter: string): number {
  return LETTERS.indexOf(letter);
}

/** Höchste zulässige BACnet Device Instance (22 Bit, 4'194'303 ist reserviert). */
export const MAX_DEVICE_INSTANCE = 4_194_302;

export type DeviceInstanceError =
  | { readonly code: "CONTROLLER_LETTER_INVALID"; readonly letter: string }
  | {
      readonly code: "INPUT_INVALID";
      readonly field: "iwsNumber" | "buildingGroup";
      readonly value: number;
    }
  | { readonly code: "PR-09"; readonly reason: "out-of-range"; readonly value: number };

/**
 * Device Instance = IWS-Nummer + Controller-Index (zweistellig) + Gebäudegruppe (dreistellig).
 * B15, Controller C, Gebäudegruppe 228 ergibt 1502228 (FA-206). Eindeutigkeit im Mandanten prüft PR-09.
 * Ab IWS-Nummer 42 überschreitet das Schema den BACnet-Bereich; dann ist eine manuelle Instance nötig.
 */
export function suggestDeviceInstance(
  iwsNumber: number,
  controllerLetter: string,
  buildingGroup: number,
): Result<number, DeviceInstanceError> {
  const indexValue = controllerIndex(controllerLetter);
  if (indexValue < 0 || controllerLetter.length !== 1) {
    return err({ code: "CONTROLLER_LETTER_INVALID", letter: controllerLetter });
  }
  if (!Number.isInteger(iwsNumber) || iwsNumber < 1 || iwsNumber > 999) {
    return err({ code: "INPUT_INVALID", field: "iwsNumber", value: iwsNumber });
  }
  if (!Number.isInteger(buildingGroup) || buildingGroup < 1 || buildingGroup > 999) {
    return err({ code: "INPUT_INVALID", field: "buildingGroup", value: buildingGroup });
  }
  const index = String(indexValue).padStart(2, "0");
  const value = Number(`${iwsNumber}${index}${String(buildingGroup).padStart(3, "0")}`);
  return isValidDeviceInstance(value)
    ? ok(value)
    : err({ code: "PR-09", reason: "out-of-range", value });
}

/** Liegt die Device Instance im BACnet-Bereich 0–4'194'302? */
export function isValidDeviceInstance(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_DEVICE_INSTANCE;
}

/**
 * Nächste Position NN pro Apparat, Anlage und Controller: höchste vorhandene + 1.
 * Höchste R07Vtl31 ergibt 32 (T-04), unabhängig vom Anlageteil.
 */
export function suggestPosition(
  existingPositions: Iterable<number>,
): Result<number, NumberingError> {
  return nextAfterHighest(existingPositions, 1, 99, "Position");
}

/** Nächster Raum bzw. nächste Zone pro Anlage: R01, R02 vorhanden ergibt R03 (FA-210). */
export function suggestRoomIndex(
  kind: RoomKind,
  existingIndices: Iterable<number>,
): Result<number, NumberingError> {
  return nextAfterHighest(existingIndices, 1, 99, kind === "R" ? "Raum" : "Zone");
}

/** Kürzel eines Raums oder einer Zone, z. B. R03. */
export function formatRoomCode(kind: RoomKind, index: number): string {
  return `${kind}${String(index).padStart(2, "0")}`;
}

/**
 * Nächste BACnet-Instanznummer pro Objekttyp und Controller: höchste vorhandene + 1 (Pflichtenheft 6.6).
 * Danach ändert InfraLink sie nicht mehr von selbst.
 */
export function suggestInstanceNumber(
  existingForTypeAndController: Iterable<number>,
): Result<number, NumberingError> {
  return nextAfterHighest(existingForTypeAndController, 1, 4_194_302, "Instanznummer");
}

/** FA-210 · Nur in Spalte R erkennbare Nummern im Format der Referenz vorschlagen.
 * Eine Bestätigung durch den Planer bleibt auch bei nur einem Treffer erforderlich. */
export function suggestRoomNumber(texts: ReadonlyArray<string>): string | null {
  let candidate: string | null = null;
  for (const text of texts) {
    for (const match of text.matchAll(/(?:^|[\s(/,;])(\d{1,2}-\d{3}[A-Za-z]?)(?=$|[\s)/,;])/gu)) {
      const number = match[1];
      if (number !== undefined) {
        if (candidate !== null && candidate !== number) {
          return null;
        }
        candidate = number;
      }
    }
  }
  return candidate;
}
