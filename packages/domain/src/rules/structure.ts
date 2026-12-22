import type { PlantNumberError } from "../formats.ts";
import { formatCabinetNumber, parseCabinetNumber, validatePlantNumber } from "../formats.ts";
import { assertNever } from "../values.ts";
import type { PlantCodeRange } from "../model.ts";
import type { Finding, FindingTarget } from "./finding.ts";

/** Höchstlänge der Bezeichnung von Schaltschrank und Anlage (PR-04). */
export const STRUCTURE_NAME_MAX_LENGTH = 40;

/** PR-05 ist eine Warnung, die das Speichern nicht verhindert. */
export function structureNameWarning(name: string): string {
  return /[.,]/.test(name) ? "Die Bezeichnung enthält Punkt oder Komma." : "";
}

function checkName(name: string, target: FindingTarget): ReadonlyArray<Finding> {
  const findings: Array<Finding> = [];
  if (name.length > STRUCTURE_NAME_MAX_LENGTH || /[\r\n]/.test(name)) {
    findings.push({
      rule: "PR-04",
      severity: "blocks-save",
      message: `Die Bezeichnung hat ${name.length} Zeichen oder einen Zeilenumbruch; erlaubt sind 40 Zeichen auf einer Zeile.`,
      hint: "Bezeichnung kürzen.",
      target: { ...target, field: "name" },
    });
  }
  const warning = structureNameWarning(name);
  if (warning) {
    findings.push({
      rule: "PR-05",
      severity: "warning",
      message: warning,
      hint: "Wenn möglich ohne Punkt und Komma schreiben.",
      target: { ...target, field: "name" },
    });
  }
  return findings;
}

/** Schreibweisen wie 228_1111_00 und 228 1111 00 gelten als dieselbe Nummer. */
function normalizeCabinetNumber(value: string): string {
  const parsed = parseCabinetNumber(value);
  return parsed.ok ? formatCabinetNumber(parsed.value) : value.trim();
}

/** Prüft einen Schaltschrank: Bezeichnung (PR-04, PR-05) und eindeutige Nummer pro Gebäudegruppe (PR-09). */
export function checkCabinetRules(
  cabinet: { readonly number: string; readonly name: string },
  otherNumbersInBuildingGroup: ReadonlySet<string>,
): ReadonlyArray<Finding> {
  const target = { cabinet: cabinet.number };
  const findings = [...checkName(cabinet.name, target)];
  const others = new Set([...otherNumbersInBuildingGroup].map(normalizeCabinetNumber));
  if (others.has(normalizeCabinetNumber(cabinet.number))) {
    findings.push({
      rule: "PR-09",
      severity: "blocks-save",
      message: `Schaltschrank ${cabinet.number} existiert in der Gebäudegruppe bereits.`,
      hint: "Den Nummernvorschlag übernehmen.",
      target: { ...target, field: "number" },
    });
  }
  return findings;
}

function plantMessage(error: PlantNumberError): string {
  switch (error.reason) {
    case "format":
      return `Anlagenummer ${error.value} ist nicht siebenstellig.`;
    case "zero-digit":
      return `Anlagenummer ${error.value} enthält eine 0.`;
    case "plant-type-range":
      return `Anlagecode ${error.plantCode} liegt in keinem gültigen Anlageart-Bereich.`;
    default:
      return assertNever(error);
  }
}

/** Prüft eine Anlage: Bezeichnung (PR-04, PR-05) und Anlagenummer (PR-08). */
export function checkPlantRules(
  plant: { readonly buildingGroup: number; readonly code: number; readonly name: string },
  plantCodeRanges: ReadonlyArray<PlantCodeRange>,
): ReadonlyArray<Finding> {
  const target = { plant: `${plant.buildingGroup} ${plant.code}` };
  const findings = [...checkName(plant.name, target)];
  const number = validatePlantNumber(plant.buildingGroup, plant.code, plantCodeRanges);
  if (!number.ok) {
    findings.push({
      rule: "PR-08",
      severity: "blocks-save",
      message: plantMessage(number.error),
      hint: "Den Nummernvorschlag übernehmen.",
      target: { ...target, field: "number" },
    });
  }
  return findings;
}
