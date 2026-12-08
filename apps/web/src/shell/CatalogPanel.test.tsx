import { describe, expect, test } from "vite-plus/test";
import { cardObjects } from "./CatalogPanel.tsx";

describe("Vorlagen-Bibliothek (FA-555, FA-408)", () => {
  test("Adresse zweistellig, NC dreistellig, Einheit am Text", () => {
    const objects = cardObjects({
      pattern: "AaaTemNN",
      title: "Anlageteil Temperatur",
      category: "Temperatur",
      version: 1,
      systemPart: "Aaa",
      apparatus: "Tem",
      position: "NN",
      objects: [
        {
          type: "AI",
          address: 1,
          textFix: "Istwert",
          hwPoints: { AI: 1 },
          unit: "°C",
          gmsVisible: true,
          optional: false,
          responsibility: "P",
        },
        {
          type: "NC",
          address: 7,
          textFix: "Meldeklasse",
          hwPoints: {},
          gmsVisible: true,
          optional: true,
          responsibility: "P",
        },
      ],
    });
    expect(objects).toEqual([
      { type: "AI", address: "AI01", text: "Istwert [°C]", optional: false },
      { type: "NC", address: "NC007", text: "Meldeklasse", optional: true },
    ]);
  });
});
