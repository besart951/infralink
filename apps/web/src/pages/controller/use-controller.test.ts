import { expect, test } from "vite-plus/test";
import { resolveSheet } from "./use-controller.ts";

test("FA-209: exakter GA-Code bestimmt das Blatt, kein Rückfall auf die SPS", () => {
  const device = { id: "room", gaDevice: "BBA" };
  const b = { letter: "B", mstpDevices: [device] };
  expect(resolveSheet([b], "BBA")).toEqual({ controller: b, mstp: device });
  expect(resolveSheet([b], "BAA")?.controller).toBe(b);
  expect(resolveSheet([b], "BAA")?.mstp).toBeUndefined();
  for (const ga of ["B", "BAZ", "BBB", "BZA", "ABA", "BAA1"]) {
    expect(resolveSheet([b], ga)).toBeUndefined();
  }
});
