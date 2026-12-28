import type { BacnetObject } from "./model.ts";
import type { BacnetObjectType, HwPoint } from "./values.ts";
import { HW_POINTS } from "./values.ts";

export type ControllerCounters = {
  readonly types: Readonly<Record<BacnetObjectType, number>>;
  readonly hw: Readonly<Record<HwPoint, number>>;
};

/**
 * Zähler pro Objekttyp (Anzahl Objekte) und pro HW-Punkt (Summe der Anzahlen) eines Controllers,
 * wie Zeile 14 der B5-Liste (FA-553). Bei gruppierten Zeilen sind die HW-Punkte
 * bereits summiert. Nur der Zähler des Objekttyps erhält die Anzahl der Gruppe.
 */
export function countController(
  objects: Iterable<Pick<BacnetObject, "type" | "hwPoints"> & { readonly objectCount?: number }>,
): ControllerCounters {
  const types: Record<BacnetObjectType, number> = {
    AI: 0,
    AO: 0,
    AV: 0,
    BI: 0,
    BO: 0,
    BV: 0,
    MI: 0,
    MO: 0,
    MV: 0,
    CA: 0,
    EE: 0,
    LP: 0,
    NC: 0,
    SC: 0,
    TL: 0,
  };
  const hw: Record<HwPoint, number> = { DO: 0, AO: 0, DI: 0, AI: 0 };
  for (const object of objects) {
    types[object.type] += object.objectCount ?? 1;
    for (const point of HW_POINTS) {
      hw[point] += object.hwPoints[point] ?? 0;
    }
  }
  return { types, hw };
}
