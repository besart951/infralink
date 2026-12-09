import { describe, expect, test } from "vite-plus/test";
import { fromSwissWallClock } from "../../src/imports/workbook.ts";

/** AU in der B5-Datei ist Zürcher Wanduhrzeit; die Bibliothek liefert sie als UTC (T-03). */
describe("AU als Zürcher Zeit lesen", () => {
  test("Winterzeit: 17.03.2022 15:46 in Zürich ist 14:46 UTC", () => {
    expect(fromSwissWallClock(new Date("2022-03-17T15:46:00Z")).toISOString()).toBe(
      "2022-03-17T14:46:00.000Z",
    );
  });

  test("Sommerzeit: 01.07.2021 10:00 in Zürich ist 08:00 UTC", () => {
    expect(fromSwissWallClock(new Date("2021-07-01T10:00:00Z")).toISOString()).toBe(
      "2021-07-01T08:00:00.000Z",
    );
  });

  test("Umstellung: 27.03.2022 03:30 (nach der Umstellung) ist 01:30 UTC", () => {
    expect(fromSwissWallClock(new Date("2022-03-27T03:30:00Z")).toISOString()).toBe(
      "2022-03-27T01:30:00.000Z",
    );
  });
});

describe("Rundung der Excel-Zeit", () => {
  test("10:09:59.999 aus der Gleitkommazahl wird 10:10", () => {
    expect(fromSwissWallClock(new Date("2023-08-15T10:09:59.999Z")).toISOString()).toBe(
      "2023-08-15T08:10:00.000Z",
    );
  });
});

describe("Mehrdeutige Stunde bei der Umstellung auf Winterzeit", () => {
  test("30.10.2022 02:30 gibt es zweimal; die Datei sagt nicht welche, es gilt die Winterzeit", () => {
    expect(fromSwissWallClock(new Date("2022-10-30T02:30:00Z")).toISOString()).toBe(
      "2022-10-30T01:30:00.000Z",
    );
  });
});
