import { describe, expect, test } from "vite-plus/test";
import type { BacnetObject, HwPointCounts } from "../src/index.ts";
import {
  BACNET_OBJECT_TYPES,
  buildObjectName,
  countController,
  isOneOf,
  parseObjectName,
} from "../src/index.ts";
import reference from "./fixtures/reference-228-1111-00.json" with { type: "json" };

/**
 * Freigegebenes Referenzprojekt 228 1111 00 (Pflichtenheft 8): Objektnamen, HW-Punkte und Zeile 14
 * aus der fertigen Excel-Liste. Die Excel ist bei Regeln führend.
 */
type ReferenceObject = { name: string; type: string; hw?: HwPointCounts; ref?: string };
type ReferenceController = {
  totals: { types: Record<string, number>; hw: Record<string, number> };
  fieldDevices: Array<string>;
  objects: Array<ReferenceObject>;
};
const controllers: Record<"AAA" | "BAA" | "CAA", ReferenceController> = reference;

/** Objekte für die Zähler; der Typ kommt aus der Namensendung. */
function counted(
  objects: ReadonlyArray<ReferenceObject>,
  withHw: boolean,
): Array<Pick<BacnetObject, "type" | "hwPoints">> {
  return objects.flatMap((object) =>
    isOneOf(BACNET_OBJECT_TYPES, object.type)
      ? [{ type: object.type, hwPoints: withHw ? (object.hw ?? {}) : {} }]
      : [],
  );
}

describe.each(Object.entries(controllers))("Referenz-Controller %s", (gaDevice, controller) => {
  test("jeder Object Name lässt sich zerlegen und identisch wieder bilden (inkl. NC007)", () => {
    const failures = controller.objects.flatMap((object) => {
      const parsed = parseObjectName(object.name);
      if (!parsed.ok) {
        return [object.name];
      }
      const { iws, buildingGroup, plant, systemPart, apparatus, position, objectType, address } =
        parsed.value;
      if (
        iws === undefined ||
        buildingGroup === undefined ||
        plant === undefined ||
        systemPart === undefined ||
        apparatus === undefined ||
        position === undefined ||
        objectType === undefined ||
        address === undefined
      ) {
        return [object.name];
      }
      const rebuilt = buildObjectName({
        iws,
        buildingGroup,
        plant,
        gaDevice,
        systemPart,
        apparatus,
        position,
        objectType,
        address,
      });
      return rebuilt.ok && rebuilt.value === object.name ? [] : [object.name];
    });
    expect(failures).toEqual([]);
  });

  test("FA-553, PR-20, NFA-102 · Summen je Typ ergeben dieselben Objekt- und HW-Zähler wie die Einzelzeilen", () => {
    const objects = counted(controller.objects, true);
    const totals = BACNET_OBJECT_TYPES.map((type) => {
      const entries = objects.filter((object) => object.type === type);
      return { type, objectCount: entries.length, hwPoints: countController(entries).hw };
    });
    expect(countController(totals)).toEqual(countController(objects));
  });

  test("HW-Punkte summiert ergeben Zeile 14 (FA-553, PR-20 Anzahl pro Typ)", () => {
    const counters = countController(counted(controller.objects, true));
    expect(counters.hw).toEqual(controller.totals.hw);
  });
});

describe("Zeile 14 Objekttypen (FA-553)", () => {
  test("BAA und CAA stimmen bis auf den bekannten Excel-Fehler: SgkSig BV01 zusätzlich als BI markiert", () => {
    for (const gaDevice of ["BAA", "CAA"] as const) {
      const controller = controllers[gaDevice];
      const counters = countController(counted(controller.objects, false));
      expect({ ...counters.types, BI: counters.types.BI + 1 }).toEqual(controller.totals.types);
    }
  });

  test("AAA: Zeile 14 der Excel zählt zu wenig, weil die Formeln nur bis Zeile 819 reichen", () => {
    const controller = controllers.AAA;
    const counters = countController(counted(controller.objects, false));
    // Objekte bis Zeile 860; =SUM($Y$19:$Y$833) usw. Die Zähler zählen alle Objekte (FA-553).
    expect(counters.types.AV).toBe(245);
    expect(controller.totals.types.AV).toBe(234);
  });

  test("MI01 Betriebswahl zählt DI 3", () => {
    expect(
      countController([
        { type: "MI", hwPoints: { DI: 3 } },
        { type: "BO", hwPoints: { DO: 1, DI: 1 } },
      ]).hw,
    ).toEqual({
      DO: 1,
      AO: 0,
      DI: 4,
      AI: 0,
    });
  });

  test("Referenzliste hat eine Feldgerätezeile ohne Anlagecode (bekannter Datenfehler, PR-02)", () => {
    const broken = Object.values(controllers).flatMap((controller) =>
      controller.fieldDevices.filter((name) => name.includes("__")),
    );
    expect(broken).toEqual(["B015_228__AAA_R01Tem01"]);
  });
});
