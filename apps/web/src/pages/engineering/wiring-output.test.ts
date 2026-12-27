// @vitest-environment node
import { expectNormalExcelStyle } from "../../test/excel.ts";
import { tabularWorkbook } from "../../exports/tabular.ts";
import { expect, test } from "vite-plus/test";
import { wiringSheets } from "./wiring-output.ts";

test("FA-816 PR-20 · Belegung, Reserve und offener Einzelbedarf im Export", async () => {
  const reserves = {
    id: "chan1",
    code: "1",
    terminal: "=X1",
    connection: "Kontakt",
    reserve: true,
    kind: "DI",
    target: null,
  } as const;
  const sheets = wiringSheets({
    version: 4,
    expiredPoints: [],
    needs: [
      {
        id: "mi",
        name: "MI01",
        description: "Betriebswahl",
        counts: { DO: 0, AO: 0, DI: 3, AI: 0 },
      },
    ],
    modules: [
      {
        label: "Digitale Eingänge",
        slot: "3",
        id: "m",
        channels: [
          reserves,
          {
            ...reserves,
            id: "chan2",
            reserve: false,
            code: "2",
            terminal: "X2",
            target: { objectId: "mi", kind: "DI", ordinal: 2 },
          },
        ],
      },
    ],
    previousNames: {},
  });
  const bytes = new Uint8Array(await (await tabularWorkbook(sheets)).arrayBuffer());
  expectNormalExcelStyle(bytes);
  expect(sheets.map((s) => s.name)).toEqual(["Bilanz", "Kanäle", "Offene Punkte"]);
  expect(sheets[1]?.rows[0]).toEqual(expect.arrayContaining(["=X1", "Reserve"]));
  expect(sheets[1]?.rows[1]).toEqual(expect.arrayContaining(["X2", "MI01", "Belegt"]));
  expect(sheets[2]?.rows.map((r) => r.at(-1))).toEqual([1, 3]);
});
