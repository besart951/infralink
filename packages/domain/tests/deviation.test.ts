import { describe, expect, test } from "vite-plus/test";
import type { BacnetObject, ObjectDataTemplate } from "../src/index.ts";
import {
  diffTemplates,
  expandFieldDevice,
  findDeviations,
  planTemplateUpdate,
} from "../src/index.ts";
import { aaaPueNN } from "./fixtures/templates.ts";

function expand(template: ObjectDataTemplate): ReadonlyArray<BacnetObject> {
  const result = expandFieldDevice({
    template,
    name: {
      iws: { letter: "B", number: 15 },
      buildingGroup: 228,
      plant: 3614,
      gaDevice: "AAA",
      systemPart: "Vrl",
      apparatus: "Pue",
      position: 1,
    },
    systemPartApparatusText: "Vorlauf Pumpe",
    enabledOptionals: new Set(),
    placeholderValues: {},
  });
  if (!result.ok) {
    throw new Error("Expansion im Test fehlgeschlagen");
  }
  return result.value.objects;
}

const base = expand(aaaPueNN);

describe("findDeviations (FA-506, FA-507, PR-18)", () => {
  test("unverändertes Gerät hat keine Abweichungen", () => {
    expect(findDeviations(base, base)).toEqual([]);
  });

  test("überschriebenes Feld zeigt den Vorlagenwert", () => {
    const actual = base.map((object) =>
      object.type === "BO" && object.address === 1 ? { ...object, notificationClass: 100 } : object,
    );
    expect(findDeviations(base, actual)).toEqual([
      {
        kind: "overridden",
        address: "BO01",
        field: "notificationClass",
        templateValue: 98,
        value: 100,
      },
    ]);
  });

  test("eigenes Objekt ist eine Abweichung", () => {
    const first = base[0];
    if (first === undefined) {
      throw new Error("Vorlage ohne Objekte");
    }
    const custom: BacnetObject = { ...first, type: "AV", address: 50, origin: "custom" };
    expect(findDeviations(base, [...base, custom])).toEqual([
      { kind: "custom-object", address: "AV50" },
    ]);
  });
});

describe("Vorlagen-Update (FA-405, T-09)", () => {
  const extended: ObjectDataTemplate = {
    ...aaaPueNN,
    version: 2,
    objects: [
      ...aaaPueNN.objects.map((object) =>
        object.type === "BO" && object.address === 1
          ? { ...object, notificationClass: 99 }
          : object,
      ),
      {
        type: "AV",
        address: 30,
        textFix: "Drehzahl",
        hwPoints: {},
        gmsVisible: true,
        optional: false,
        responsibility: "P",
      },
    ],
  };

  test("neues Objekt und geändertes Feld werden erkannt", () => {
    expect(diffTemplates(aaaPueNN, extended)).toEqual([
      { kind: "changed", address: "BO01", fields: ["notificationClass"], hwPointsChanged: false },
      { kind: "added", address: "AV30", object: extended.objects.at(-1) },
    ]);
  });

  test("Überschreibung desselben Felds ist ein Konflikt", () => {
    const actual = base.map((object) =>
      object.type === "BO" && object.address === 1 ? { ...object, notificationClass: 100 } : object,
    );
    const plan = planTemplateUpdate(aaaPueNN, extended, findDeviations(base, actual));
    expect(plan.conflicts).toEqual([{ address: "BO01", field: "notificationClass" }]);
    expect(plan.changes).toHaveLength(2);
  });

  test("entferntes Objekt wird erkannt", () => {
    const reduced = { ...aaaPueNN, version: 2, objects: aaaPueNN.objects.slice(1) };
    expect(diffTemplates(aaaPueNN, reduced)).toEqual([{ kind: "removed", address: "BO01" }]);
  });
});

describe("diffTemplates: Bemerkung und HW-Anzahl", () => {
  test("geänderte Bemerkung und HW-Anzahl werden erkannt, Reihenfolge der HW-Typen nicht", () => {
    const changed: ObjectDataTemplate = {
      ...aaaPueNN,
      version: 2,
      objects: aaaPueNN.objects.map((object) => {
        if (object.type === "BO" && object.address === 1) {
          return { ...object, hwPoints: { DI: 1, DO: 1 } };
        }
        if (object.type === "EE") {
          return { ...object, remark: "Instandhaltungsmeldung nach 10000 h" };
        }
        if (object.type === "BI" && object.address === 1) {
          return { ...object, hwPoints: { DI: 2 } };
        }
        return object;
      }),
    };
    expect(diffTemplates(aaaPueNN, changed)).toEqual([
      { kind: "changed", address: "BI01", fields: [], hwPointsChanged: true },
      { kind: "changed", address: "EE01", fields: ["remark"], hwPointsChanged: false },
    ]);
  });
});
