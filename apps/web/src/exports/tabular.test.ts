import { expect, test, vi } from "vite-plus/test";
import { strFromU8, unzipSync } from "fflate";
import { csvBundle, stableWorkbook } from "./tabular.ts";

test("FA-818 T-25 · XLSX und CSV als texttreue, wiederholbare Ausgaben", async () => {
  const data = [
    {
      name: "Übergabe",
      columns: ["Signal", "Menge", "Bezeichnung", "Bemerkung"],
      rows: [
        ["0–10 V", 0, "=A1;Test", "Code\nA"],
        ["DO", 3, "-5", "Büro"],
      ],
    },
  ];
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
    const csv = csvBundle(data);
    expect(strFromU8(unzipSync(csv)["Übergabe.csv"] ?? new Uint8Array())).toContain(
      '0–10 V;0;"\'=A1;Test";"Code\nA"',
    );
    const first = await stableWorkbook(data);
    const zip = unzipSync(first);
    const sheet = strFromU8(zip["xl/worksheets/sheet1.xml"] ?? new Uint8Array());
    expect(sheet).toContain("<v>0</v>");
    expect(sheet).not.toContain("<f>");
    vi.setSystemTime(new Date("2026-02-02T00:00:00Z"));
    expect(csvBundle(data)).toEqual(csv);
    expect(await stableWorkbook(data)).toEqual(first);
  } finally {
    vi.useRealTimers();
  }
});

test("FA-818 · Standardstil ist für unabhängige Excel-Leser vorhanden", async () => {
  const data = await stableWorkbook([{ name: "Liste", columns: ["Wert"], rows: [[0]] }]);
  const css = strFromU8(unzipSync(data)["xl/styles.xml"] ?? new Uint8Array());
  const xml = new DOMParser().parseFromString(css, "application/xml");
  expect(xml.querySelector("cellStyles cellStyle")?.getAttribute("builtinId")).toBe("0");
  expect(xml.querySelector("cellStyleXfs xf")).not.toBeNull();
});
