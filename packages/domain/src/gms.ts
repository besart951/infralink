import type { EdeTarget } from "./ede.ts";
import { err, ok } from "./result.ts";

export type GmsSnapshot = {
  readonly controller: string;
  readonly deviceInstance: number;
  readonly objects: ReadonlyArray<EdeTarget>;
};

export const GMS_PAGE_SIZE = 50;
export const COMPARISON_MODES = ["local", "integrator"] as const;
export type ComparisonMode = (typeof COMPARISON_MODES)[number];
export const GMS_DIFFERENCES = ["missing", "extra", "name", "unit", "states"] as const;
type Change = {
  readonly field: (typeof GMS_DIFFERENCES)[number];
  readonly expected: string | number | ReadonlyArray<string> | null;
  readonly actual: string | number | ReadonlyArray<string> | null;
};
type Difference = Pick<EdeTarget, "type" | "instanceNumber" | "objectName"> & {
  readonly expectedPosition: number | null;
  readonly actualPosition: number | null;
  readonly changes: ReadonlyArray<Change>;
};
type Row = { readonly position: number; readonly item: EdeTarget };

/** T-12 · Gleiche Nummern bei verschiedenen Typen sind zulässig. */
function index(objects: ReadonlyArray<EdeTarget>) {
  const entries = new Map<string, Row>();
  const names = new Set<string>();
  for (const [offset, item] of objects.entries()) {
    const key = item.type + "/" + item.instanceNumber;
    if (entries.has(key) || names.has(item.objectName)) {
      return undefined;
    }
    entries.set(key, { position: offset + 1, item });
    names.add(item.objectName);
  }
  return entries;
}

/** FA-825 · Eine Abweichung pro Objekt und Feld. Auch ein leeres Ziel meldet den Fehlbestand. */
export function compareGms(expected: GmsSnapshot, actual: GmsSnapshot) {
  const left = index(expected.objects);
  if (!left?.size) {
    return err("INVALID_SOURCE" as const);
  }
  const right = index(actual.objects);
  if (!right) {
    return err("INVALID_TARGET" as const);
  }
  if (
    expected.deviceInstance !== actual.deviceInstance ||
    expected.controller !== actual.controller
  ) {
    return err("DEVICE_MISMATCH" as const);
  }
  const differences: Array<Difference> = [];
  let names = 0;
  let units = 0;
  let stateTexts = 0;
  let missing = 0;
  let extra = 0;
  for (const [key, { position, item }] of left) {
    const other = right.get(key);
    const changes: Array<Change> = [];
    if (!other) {
      missing += 1;
      changes.push({ field: "missing", expected: item.objectName, actual: null });
    } else {
      const value = other.item;
      if (item.objectName !== value.objectName) {
        names += 1;
        changes.push({ field: "name", expected: item.objectName, actual: value.objectName });
      }
      if (item.unitCode !== value.unitCode) {
        units += 1;
        changes.push({ field: "unit", expected: item.unitCode, actual: value.unitCode });
      }
      if (
        item.stateTexts.length !== value.stateTexts.length ||
        item.stateTexts.some((text, i) => text !== value.stateTexts[i])
      ) {
        stateTexts += 1;
        changes.push({ field: "states", expected: item.stateTexts, actual: value.stateTexts });
      }
    }
    if (changes.length) {
      differences.push({
        objectName: item.objectName,
        type: item.type,
        instanceNumber: item.instanceNumber,
        expectedPosition: position,
        actualPosition: other?.position ?? null,
        changes,
      });
    }
  }
  for (const [key, { item, position }] of right) {
    if (!left.has(key)) {
      extra += 1;
      differences.push({
        objectName: item.objectName,
        type: item.type,
        instanceNumber: item.instanceNumber,
        expectedPosition: null,
        actualPosition: position,
        changes: [{ field: "extra", expected: null, actual: item.objectName }],
      });
    }
  }
  const summary = {
    ok: differences.length === 0,
    expected: left.size,
    actual: right.size,
    missing,
    extra,
    names,
    stateTexts,
    units,
  };
  return ok({ summary, differences });
}

export type GmsSummary = Extract<ReturnType<typeof compareGms>, { ok: true }>["value"]["summary"];
