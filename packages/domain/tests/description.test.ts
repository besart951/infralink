import { describe, expect, test } from "vite-plus/test";
import { composeDescription, DESCRIPTION_MAX_LENGTH, resolveTextIndividual } from "../src/index.ts";

describe("composeDescription (Pflichtenheft 3.4)", () => {
  test("Referenzbeispiel Raum Ventil Decke 1-146 Stellwert", () => {
    expect(
      composeDescription({
        systemPartApparatusText: "Raum Ventil",
        textIndividual: "Decke 1-146",
        textFix: "Stellwert",
      }),
    ).toEqual({ ok: true, value: "Raum Ventil Decke 1-146 Stellwert" });
  });

  test("ohne Text-Individuell wie in der Referenzliste", () => {
    expect(
      composeDescription({
        systemPartApparatusText: "SGK Automationsstation",
        textFix: "Watchdog von GMS",
      }),
    ).toEqual({ ok: true, value: "SGK Automationsstation Watchdog von GMS" });
  });

  test("mehr als 250 Zeichen ergeben PR-03", () => {
    const result = composeDescription({
      systemPartApparatusText: "x".repeat(DESCRIPTION_MAX_LENGTH + 1),
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "PR-03", reason: "too-long", length: 251 },
    });
  });

  test("genau 250 Zeichen sind erlaubt", () => {
    expect(
      composeDescription({ systemPartApparatusText: "x".repeat(DESCRIPTION_MAX_LENGTH) }).ok,
    ).toBe(true);
  });

  test("Zeilenumbruch ergibt PR-03", () => {
    expect(composeDescription({ systemPartApparatusText: "Raum", textFix: "Stell\nwert" })).toEqual(
      {
        ok: false,
        error: { code: "PR-03", reason: "line-break" },
      },
    );
  });
});

describe("resolveTextIndividual (FA-505)", () => {
  test("Wert des Feldgeräts gilt für alle Objekte", () => {
    expect(resolveTextIndividual("1-146", undefined)).toBe("1-146");
  });

  test("Objekt überschreibt den Wert des Feldgeräts", () => {
    expect(resolveTextIndividual("1-146", "Decke 1-146")).toBe("Decke 1-146");
  });

  test("leerer String am Objekt entfernt den Text bewusst", () => {
    expect(resolveTextIndividual("1-146", "")).toBe("");
  });
});
