import { describe, expect, test } from "vite-plus/test";
import type { ControllerStatus } from "../src/index.ts";
import {
  assertNever,
  BACNET_OBJECT_TYPES,
  CONTROLLER_STATUSES,
  HW_POINTS,
  isOneOf,
} from "../src/index.ts";

function label(status: ControllerStatus): string {
  switch (status) {
    case "draft":
      return "Entwurf";
    case "review-phase-3":
      return "In Prüfung Phase 3";
    case "released-phase-3":
      return "Freigegeben Phase 3";
    case "execution-phase-5":
      return "Ausführung Phase 5";
    case "review-phase-5":
      return "In Prüfung Phase 5";
    case "accepted":
      return "Abgenommen";
    default:
      return assertNever(status);
  }
}

describe("Wertemengen", () => {
  test("15 BACnet-Objekttypen wie B5-Spalten W–AK", () => {
    expect(BACNET_OBJECT_TYPES).toHaveLength(15);
    expect(BACNET_OBJECT_TYPES[0]).toBe("AI");
    expect(BACNET_OBJECT_TYPES.at(-1)).toBe("TL");
  });

  test("4 HW-Punkte wie B5-Spalten AP–AS", () => {
    expect(HW_POINTS).toEqual(["DO", "AO", "DI", "AI"]);
  });

  test("isOneOf verengt gespeicherte Strings auf die Wertemenge", () => {
    expect(isOneOf(BACNET_OBJECT_TYPES, "AV")).toBe(true);
    expect(isOneOf(BACNET_OBJECT_TYPES, "XX")).toBe(false);
  });

  test("exhaustiver switch über den Controller-Status", () => {
    expect(CONTROLLER_STATUSES.map(label)).toHaveLength(6);
  });
});
