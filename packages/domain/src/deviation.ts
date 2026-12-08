import type { BacnetObject, ObjectDataTemplate, TemplateObject } from "./model.ts";
import type { HwPointCounts } from "./values.ts";
import { HW_POINTS, isOneOf } from "./values.ts";
import { objectAddress } from "./template.ts";

/** Felder, die pro Objekt gegenüber der Vorlage überschrieben werden dürfen (FA-505, FA-506). */
export const OVERRIDABLE_FIELDS = [
  "textFix",
  "textIndividual",
  "stateText",
  "notificationClass",
  "alarmDefinition",
  "gmsVisible",
] as const;
export type OverridableField = (typeof OVERRIDABLE_FIELDS)[number];

type FieldValue = string | number | boolean | undefined;

/** Abweichung eines Feldgeräts von seiner Vorlage (PR-18). */
export type Deviation =
  | {
      readonly kind: "overridden";
      readonly address: string;
      readonly field: OverridableField;
      readonly templateValue: FieldValue;
      readonly value: FieldValue;
    }
  | { readonly kind: "custom-object"; readonly address: string };

function keyOf(object: Pick<BacnetObject, "type" | "address">): string {
  return objectAddress(object.type, object.address);
}

/**
 * Vergleicht die aktuellen Objekte eines Feldgeräts mit der Expansion seiner Vorlage:
 * überschriebene Felder mit Vorlagenwert und eigene Objekte (FA-506, FA-507, PR-18).
 */
export function findDeviations(
  fromTemplate: ReadonlyArray<BacnetObject>,
  actual: ReadonlyArray<BacnetObject>,
): ReadonlyArray<Deviation> {
  const expected = new Map(fromTemplate.map((object) => [keyOf(object), object]));
  const deviations: Array<Deviation> = [];
  for (const object of actual) {
    const address = keyOf(object);
    const templateObject = expected.get(address);
    if (object.origin === "custom" || templateObject === undefined) {
      deviations.push({ kind: "custom-object", address });
      continue;
    }
    for (const field of OVERRIDABLE_FIELDS) {
      if (object[field] !== templateObject[field]) {
        deviations.push({
          kind: "overridden",
          address,
          field,
          templateValue: templateObject[field],
          value: object[field],
        });
      }
    }
  }
  return deviations;
}

const COMPARED_TEMPLATE_FIELDS = [
  "textFix",
  "stateText",
  "notificationClass",
  "alarmDefinition",
  "refObject",
  "unit",
  "remark",
  "gmsVisible",
  "optional",
  "optionalGroup",
  "responsibility",
] as const satisfies ReadonlyArray<keyof TemplateObject>;
type ComparedTemplateField = (typeof COMPARED_TEMPLATE_FIELDS)[number];

/** Gleiche Anzahl pro HW-Typ, unabhängig von der Reihenfolge. */
function sameHwPoints(a: HwPointCounts, b: HwPointCounts): boolean {
  return HW_POINTS.every((point) => (a[point] ?? 0) === (b[point] ?? 0));
}

/** Änderung zwischen zwei Vorlagenversionen. */
export type TemplateChange =
  | { readonly kind: "added"; readonly address: string; readonly object: TemplateObject }
  | { readonly kind: "removed"; readonly address: string }
  | {
      readonly kind: "changed";
      readonly address: string;
      readonly fields: ReadonlyArray<ComparedTemplateField>;
      readonly hwPointsChanged: boolean;
    };

/** Unterschiede zwischen zwei Versionen derselben Vorlage (FA-405, PR-19). */
export function diffTemplates(
  previous: ObjectDataTemplate,
  next: ObjectDataTemplate,
): ReadonlyArray<TemplateChange> {
  const before = new Map(previous.objects.map((object) => [keyOf(object), object]));
  const after = new Map(next.objects.map((object) => [keyOf(object), object]));
  const changes: Array<TemplateChange> = [];
  for (const [address, object] of after) {
    const old = before.get(address);
    if (old === undefined) {
      changes.push({ kind: "added", address, object });
      continue;
    }
    const fields = COMPARED_TEMPLATE_FIELDS.filter((field) => old[field] !== object[field]);
    const hwPointsChanged = !sameHwPoints(old.hwPoints, object.hwPoints);
    if (fields.length > 0 || hwPointsChanged) {
      changes.push({ kind: "changed", address, fields, hwPointsChanged });
    }
  }
  for (const address of before.keys()) {
    if (!after.has(address)) {
      changes.push({ kind: "removed", address });
    }
  }
  return changes;
}

/** Konflikt bei einem Vorlagen-Update: ein Feld, das am Gerät überschrieben ist, ändert sich auch in der Vorlage. */
export type UpdateConflict = { readonly address: string; readonly field: OverridableField };

/** Ergebnis von `planTemplateUpdate`. */
export type TemplateUpdatePlan = {
  readonly changes: ReadonlyArray<TemplateChange>;
  readonly conflicts: ReadonlyArray<UpdateConflict>;
};

/**
 * Was ein Update auf die neue Vorlagenversion für ein Feldgerät bedeutet: alle Änderungen und die Konflikte
 * mit eigenen Überschreibungen. Übernommen wird nur bewusst (FA-405).
 */
export function planTemplateUpdate(
  previous: ObjectDataTemplate,
  next: ObjectDataTemplate,
  deviations: ReadonlyArray<Deviation>,
): TemplateUpdatePlan {
  const changes = diffTemplates(previous, next);
  const conflicts: Array<UpdateConflict> = [];
  for (const change of changes) {
    if (change.kind !== "changed") {
      continue;
    }
    for (const deviation of deviations) {
      if (
        deviation.kind === "overridden" &&
        deviation.address === change.address &&
        isOneOf(change.fields, deviation.field)
      ) {
        conflicts.push({ address: change.address, field: deviation.field });
      }
    }
  }
  return { changes, conflicts };
}
