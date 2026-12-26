import { expect, test } from "vite-plus/test";
import { planRowLabels } from "../src/schematic-changes.ts";
import { emptyEstimate } from "../src/schematic.ts";

test("FA-704 · Namen gleichnamiger Zonen und Räume im damaligen Stand sichern", () => {
  const room = { page: 1, name: "Nord", outline: [], supply: null, extract: null };
  const plan = {
    pages: [{ capacity: null, note: "" }],
    rooms: [
      { ...room, id: "r1" },
      { ...room, id: "r2" },
    ],
    zones: [
      { id: "z1", roomId: "r1", name: "Büro" },
      { id: "z2", roomId: "r2", name: "Büro" },
    ],
    positions: [
      {
        id: "p",
        page: 1,
        x: 0,
        y: 0,
        label: "T",
        bmk: "",
        signal: "",
        communication: "",
        source: null,
        note: "",
        zoneId: "z2",
        estimate: emptyEstimate,
      },
    ],
  };
  const labels = planRowLabels(plan, new Set(["position:p", "zone:z1"]));
  expect(labels["zone:z2"]).toBe("Regelzone 02 · Büro");
  expect(labels["room:r1"]).toBe("Planraum 01 · Nord");
  expect(labels["zone:z1"]).not.toEqual(labels["zone:z2"]);
});
