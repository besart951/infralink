import { expect, test } from "vite-plus/test";
import { labelIssues, labelTarget, renderDeviceLabel } from "../src/index.ts";

const valve = {
  name: "B015_228_2111_BAA_R03Vtl14",
  plantCode: 2111,
  apparatus: "Vtl",
  position: 14,
  systemPart: "R03",
  roomNumber: "1-146",
  bmk: null,
  textIndividual: null,
};

test("FA-815 T-22 · Zusatzbeschriftung mit Pflichtfeldern verändert weder Raum noch Namensschema", () => {
  const label = renderDeviceLabel(valve, [
    { field: "roomNumber", before: "", digits: 0, required: true, literal: "" },
    { field: "bmk", before: " / ", digits: 0, required: false, literal: "" },
    { field: "systemPart", before: " · ", digits: 0, required: true, literal: "" },
    { field: "apparatus", before: "-", digits: 0, required: true, literal: "" },
    { field: "position", before: "", digits: 3, required: true, literal: "" },
  ]);
  expect(label).toEqual({ text: "1-146 · R03-Vtl014", missing: [] });
  expect(valve.name).toBe("B015_228_2111_BAA_R03Vtl14");
});

test("FA-815 · führen, aber nie kürzen oder aus UG01 einen Raum ableiten", () => {
  const part = {
    field: "roomNumber",
    before: " / ",
    digits: 0,
    required: true,
    literal: "",
  } as const;
  const result = renderDeviceLabel({ ...valve, systemPart: "UG0", roomNumber: null }, [
    { ...part, field: "bmk", required: false },
    part,
    { ...part, field: "literal", literal: "UG01" },
    { ...part, field: "plantCode", digits: 2 },
    { ...part, field: "name" },
  ]);
  expect(result).toEqual({ text: "UG01 / 2111 / " + valve.name, missing: ["roomNumber"] });
});

test("FA-815 T-22 · Quelle, verwendbare Teile und Geltung werden vor einer Freigabe geprüft", () => {
  const def = {
    name: "Schilder",
    purpose: "Montage",
    scope: "project",
    source: { title: "Liste", revision: "V2", location: "Blatt 3" },
    parts: [{ field: "bmk", required: true, before: "", literal: "", digits: 0 }],
  } as const;
  expect(labelIssues(def)).toEqual({});
  expect(
    labelIssues({
      ...def,
      source: { ...def.source, revision: "   " },
      parts: [{ ...def.parts[0], digits: 2 }],
    }),
  ).toMatchObject({ revision: expect.any(String), parts: expect.any(String) });
  expect(
    labelIssues({ ...def, parts: [{ ...def.parts[0], field: "literal", literal: "ABC" }] }),
  ).toMatchObject({ parts: expect.any(String) });
  expect(labelTarget("project", "sps", "proj", "proj")).toEqual({
    controllerId: null,
    projectId: "proj",
  });
  expect(labelTarget("project", "sps", null, null)).toBeUndefined();
  expect(labelTarget("project", "sps", "anderes", "proj")).toBeUndefined();
  expect(labelTarget("controller", "sps", null, "proj")).toEqual({
    controllerId: "sps",
    projectId: null,
  });
  expect(labelTarget("tenant", "sps", null, null)).toEqual({ controllerId: null, projectId: null });
  expect(labelTarget("tenant", "sps", "proj", "proj")).toBeUndefined();
});
