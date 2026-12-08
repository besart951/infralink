import { describe, expect, test } from "vite-plus/test";
import { formatIwsSegment } from "../src/index.ts";

describe("formatIwsSegment (Pflichtenheft 3.4)", () => {
  test("Referenzprojekt 228 1111 00: B15 wird zu B015", () => {
    expect(formatIwsSegment({ letter: "B", number: 15 })).toEqual({ ok: true, value: "B015" });
  });

  test("dreistellige Nummer bleibt unverändert", () => {
    expect(formatIwsSegment({ letter: "B", number: 115 })).toEqual({ ok: true, value: "B115" });
  });

  test("ungültiger Buchstabe ist ein Fehler, keine Exception", () => {
    expect(formatIwsSegment({ letter: "b", number: 15 })).toEqual({
      ok: false,
      error: { code: "IWS_LETTER_INVALID", letter: "b" },
    });
  });

  test("Nummer ausserhalb 1–999 ist ein Fehler", () => {
    expect(formatIwsSegment({ letter: "B", number: 1000 })).toEqual({
      ok: false,
      error: { code: "IWS_NUMBER_OUT_OF_RANGE", number: 1000 },
    });
  });
});
