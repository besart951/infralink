import { describe, expect, test } from "vite-plus/test";
import type { CatalogSheets, ParsedCatalog, Table } from "../src/catalog-import.ts";
import { parseCatalog, isB5Unit } from "../src/catalog-import.ts";
import { diffCatalog, nextCatalogContent, searchTemplates } from "../src/catalog-diff.ts";

/** Zeile mit Werten in bestimmten Spalten, z. B. { B: "…", AL: "BO01" }. */
function row(cells: Readonly<Record<string, string>>): ReadonlyArray<string> {
  const result: Array<string> = [];
  for (const [letters, text] of Object.entries(cells)) {
    let index = 0;
    for (const letter of letters) {
      index = index * 26 + (letter.codePointAt(0) ?? 64) - 64;
    }
    result[index - 1] = text;
  }
  return Array.from(result, (cell) => cell ?? "");
}

const PUMP = { H: "P", J: "Anlageteil", K: "Pumpe", N: "Aaa", O: "Pue", P: "NN" };

/** Auszug aus «Definition AT Funktionen» (Mastervorlage V2.2.3, Aufbau wie im Original). */
const DEFINITION: Table = [
  row({ B: "GA-Gerät:", C: "AAA" }),
  row({ B: "BACnet Object Name", C: "Description", AL: "Adresse", AT: "Bemerkungen" }),
  row({ E: "NC / (B3)", W: "AI" }),
  row({ ...PUMP }),
  row({
    ...PUMP,
    D: "Aus; Aktiv",
    E: "98",
    S: "Freigabe",
    AL: "BO01",
    AN: "I/O-Ueberwachung; Feedback_Value",
    AP: "1",
    AR: "1",
    AT: "Betriebsmeldung auf Feedback_Value",
  }),
  row({
    ...PUMP,
    D: "Ausgeloest; Normal",
    E: "98",
    S: "Sicherungsautomat",
    AL: "BI01",
    AN: "Alarm = Inactive",
    AR: "1",
  }),
  row({
    ...PUMP,
    D: "-; -; -; -; -; -; -; -; -; -; -; -; -; -; -; -",
    E: "-",
    S: "Stellwert",
    AL: "AO01",
    AQ: "1",
    AT: "0 - 100%",
  }),
  row({ ...PUMP, R: "(Entweder BI/AI = Hardware / BV/AV = Kommunikativ)" }),
  row({ ...PUMP, D: "Aus; Ein", S: "Betrieb", AL: "BI20", AR: "1", G: "Nein" }),
  row({ H: "P", J: "Anlageteil", K: "Temperatur", N: "Aaa", O: "Tem", P: "NN" }),
  row({
    H: "P",
    J: "Anlageteil",
    K: "Temperatur",
    N: "Aaa",
    O: "Tem",
    P: "NN",
    D: "Ausgeloest; Normal",
    E: "98",
    S: "Istwert",
    AL: "AI01",
    AS: "1",
    AT: "°C",
  }),
  row({ H: "U", J: "Anlageteil", K: "Pumpe", N: "Aaa", O: "Pue", P: "01" }),
  row({
    H: "U",
    J: "Anlageteil",
    K: "Pumpe",
    N: "Aaa",
    O: "Pue",
    P: "01",
    D: "Aus; Aktiv",
    S: "Freigabe",
    AL: "BV20",
  }),
  row({ H: "P", J: "Sprinkleranlage", K: "Pumpe", N: "Spa", O: "Pue", P: "NN" }),
  row({
    H: "P",
    J: "Sprinkleranlage",
    K: "Pumpe",
    N: "Spa",
    O: "Pue",
    P: "NN",
    S: "Betrieb",
    AL: "XY01",
  }),
];

const SHEETS: CatalogSheets = {
  definition: DEFINITION,
  stateTexts: [
    row({ B: "Beilage B2 | Zustandtexte" }),
    row({ B: "Ref. Nummer", C: "Inactive_Text / State_Text [1]" }),
    row({ B: "FZAG Standard - Zustandstexte" }),
    row({ B: "1000", C: "-", D: "-", S: "-; -" }),
    row({ B: "1001", C: "Aus", D: "Stufe 1", E: "-", S: "Aus; Stufe 1" }),
  ],
  notificationClasses: [
    row({ B: "Ereignis-\nkategorie", C: "BACnet \nNotification Class" }),
    row({ C: "NC", D: "Object Description" }),
    row({ B: "Personen-\nalarme", C: "3", E: "Personenalarm mit BD\nQuittierung" }),
    row({ C: "4", E: "Personenalarm mit BD" }),
    row({ B: "Störungen \nPrio. 2", C: "98", E: "Störungen Prio. 2" }),
  ],
  designations: [
    row({ B: "Abk. (19-21)", C: "Anlageteil", E: "Abk. (22-24)", F: "Apparat" }),
    row({ B: "Aaa", C: "Anlageteil", E: "Abs", F: "Antiblockierfunktion" }),
    row({ B: "Anl", C: "Anlage", E: "Pue", F: "Pumpe" }),
    row({ E: "Sol", F: "Solarmodul" }),
  ],
  hierarchy: [
    row({ B: "Abgleich_Hierarchie B4" }),
    row({ B: "1111-1399", D: "Klima- und Lueftungsanlagen" }),
    row({ B: "1111", C: "Sgk", D: "SGK", F: "Aut", G: "Automation" }),
    row({ D: "Neue Kombinationen" }),
    row({ B: "1111", C: "Nwa", F: "Pue", G: "Pumpe" }),
    row({ B: "4211-4299", D: "Sanitaeranlagen" }),
    row({ B: "4211", C: "Anl", F: "Alg" }),
  ],
};

function parsed(): ParsedCatalog {
  const result = parseCatalog(SHEETS);
  if (!result.ok) {
    throw new Error(result.error.sheet);
  }
  return result.value;
}

describe("Mastervorlage lesen (Pflichtenheft 6.3, FA-401, FA-408)", () => {
  test("Vorlagen mit Basis- und optionalen Objekten, Kategorie = Apparat", () => {
    const pump = parsed().templates.find((template) => template.pattern === "AaaPueNN");
    expect(pump).toMatchObject({
      title: "Anlageteil Pumpe",
      category: "Pumpe",
      systemPart: "Aaa",
      position: "NN",
    });
    expect(
      pump?.objects.map((object) => [`${object.type}${object.address}`, object.optional]),
    ).toEqual([
      ["BO1", false],
      ["BI1", false],
      ["AO1", false],
      ["BI20", true],
    ]);
    expect(pump?.objects[0]).toMatchObject({
      stateText: "Aus; Aktiv",
      notificationClass: 98,
      hwPoints: { DO: 1, DI: 1 },
      remark: "Betriebsmeldung auf Feedback_Value",
      gmsVisible: true,
      responsibility: "P",
    });
    expect(pump?.objects[3]).toMatchObject({
      gmsVisible: false,
      optionalGroup: "(Entweder BI/AI = Hardware / BV/AV = Kommunikativ)",
    });
  });

  test("reine Einheit wird zur Einheit, Bereiche bleiben Bemerkung (geklärt am 8.12.2026)", () => {
    expect(isB5Unit("AI", "hPa")).toBe(true);
    expect(isB5Unit("AI", "800–1100 hPa")).toBe(false);
    const templates = parsed().templates;
    const temperature = templates.find((template) => template.pattern === "AaaTemNN");
    expect(temperature?.objects[0]).toMatchObject({ unit: "°C" });
    expect(temperature?.objects[0]?.remark).toBeUndefined();
    const output = templates.find((template) => template.pattern === "AaaPueNN")?.objects[2];
    expect(output).toMatchObject({ remark: "0 - 100%" });
    expect(output?.unit).toBeUndefined();
    expect(output?.stateText).toBeUndefined();
  });

  test("PR-14: B2 behält die Position einer Lücke zwischen Zuständen", () => {
    const result = parseCatalog({
      ...SHEETS,
      stateTexts: [...SHEETS.stateTexts, row({ B: "1250", C: "Aus", D: "-", E: "Ein", F: "-" })],
    });
    expect(result.ok && result.value.stateTexts).toContainEqual({
      reference: 1250,
      text: "Aus; -; Ein",
    });
  });

  test("Zustandstexte, Meldeklassen, Bezeichnungen, Bereiche und Kombinationen", () => {
    const catalog = parsed();
    expect(catalog.stateTexts).toEqual([{ reference: 1001, text: "Aus; Stufe 1" }]);
    expect(catalog.notificationClasses).toEqual([
      { number: 3, name: "Personenalarm mit BD", category: "Personenalarme" },
      { number: 4, name: "Personenalarm mit BD", category: "Personenalarme" },
      { number: 98, name: "Störungen Prio. 2", category: "Störungen Prio. 2" },
    ]);
    expect(catalog.apparatus.map((entry) => entry.code)).toEqual(["Abs", "Pue", "Sol"]);
    expect(catalog.plantCodeRanges).toEqual([
      { from: 1111, to: 1399, name: "Klima- und Lueftungsanlagen" },
      { from: 4211, to: 4299, name: "Sanitaeranlagen" },
    ]);
    expect(
      catalog.combinations.map(
        (entry) => `${entry.plantCodeRange.from}:${entry.systemPart}${entry.apparatus}`,
      ),
    ).toEqual(["1111:SgkAut", "1111:NwaPue", "4211:AnlAlg"]);
  });

  test("unlesbare Adresse ist ein Befund mit Blatt und Zeile", () => {
    expect(parsed().issues).toEqual([
      {
        sheet: "Definition AT Funktionen",
        row: 15,
        message: "Adresse «XY01» in SpaPueNN ist nicht lesbar",
      },
    ]);
  });

  test("verdrehter Bereich wird mit Kombinationen übersprungen, doppelter Bereich zählt einmal", () => {
    const result = parseCatalog({
      ...SHEETS,
      hierarchy: [
        ...SHEETS.hierarchy,
        row({ B: "1951-1859", D: "Ueberspannungsableiter" }),
        row({ B: "1951", C: "Anl", F: "Alg" }),
        row({ B: "4211-4299", D: "SGK" }),
        row({ B: "4211", C: "Sgk", F: "Aut" }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.plantCodeRanges.map((entry) => `${entry.from}-${entry.to}`)).toEqual([
      "1111-1399",
      "4211-4299",
    ]);
    expect(result.value.combinations.some((entry) => entry.plantCodeRange.from === 1951)).toBe(
      false,
    );
    expect(result.value.combinations.at(-1)).toMatchObject({ systemPart: "Sgk", apparatus: "Aut" });
    expect(result.value.issues).toContainEqual({
      sheet: "Abgleich_Hierarchie B4",
      row: 8,
      message:
        "Bereich 1951-1859: Anfang grösser als Ende; Bereich und seine Kombinationen übersprungen",
    });
  });

  test("Kombination mit Bereich in B (wie «5711-5799 | Anl | … | Alg» in B015); RNN wird R01", () => {
    const result = parseCatalog({
      ...SHEETS,
      hierarchy: [
        ...SHEETS.hierarchy,
        row({ B: "5711-5799", D: "Warmwasseranlage" }),
        row({ B: "5711-5799", C: "Anl", D: "Anlage", F: "Alg", G: "Allgemein" }),
        row({ B: "5711-5799", C: "Spe", D: "Speicher", F: "Pue", G: "Ladepumpe" }),
        row({ B: "5711", C: "RNN", D: "Raum", F: "Tem", G: "Temperatur" }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.plantCodeRanges.find((entry) => entry.from === 5711)).toEqual({
      from: 5711,
      to: 5799,
      name: "Warmwasseranlage",
    });
    expect(
      result.value.combinations
        .filter((entry) => entry.plantCodeRange.from === 5711)
        .map((entry) => `${entry.systemPart}${entry.apparatus}`),
    ).toEqual(["AnlAlg", "SpePue", "R01Tem"]);
  });

  test("fremdes Layout wird abgelehnt", () => {
    expect(parseCatalog({ ...SHEETS, definition: [row({ B: "Irgendwas" })] })).toMatchObject({
      ok: false,
      error: { code: "SHEET_LAYOUT", sheet: "Definition AT Funktionen" },
    });
  });
});

describe("Abgleich und neue Version (Pflichtenheft 6.3, FA-404, FA-405)", () => {
  test("erste Version: alles neu, Vorlagenversion 1", () => {
    const catalog = parsed();
    const diff = diffCatalog(undefined, catalog);
    expect(diff.templates.added).toHaveLength(4);
    expect(
      nextCatalogContent(undefined, catalog).templates.every((template) => template.version === 1),
    ).toBe(true);
  });

  test("erweiterte Vorlage wird geändert und erhält Version 2; entfernte Kombination wird auslaufend (T-09)", () => {
    const first = nextCatalogContent(undefined, parsed());
    const catalog = parsed();
    const extended = {
      ...catalog,
      templates: catalog.templates.map((template) =>
        template.pattern === "AaaPueNN"
          ? {
              ...template,
              objects: [
                ...template.objects,
                {
                  type: "BI" as const,
                  address: 2,
                  textFix: "Motorschutz",
                  hwPoints: { DI: 1 },
                  gmsVisible: true,
                  optional: false,
                  responsibility: "P" as const,
                },
              ],
            }
          : template,
      ),
      combinations: catalog.combinations.filter((entry) => entry.apparatus !== "Alg"),
    };
    const diff = diffCatalog(first, extended);
    expect(
      diff.templates.changed.map((entry) => [
        entry.pattern,
        entry.changes.map((change) => change.kind),
      ]),
    ).toEqual([["AaaPueNN", ["added"]]]);
    expect(diff.templates.unchanged).toBe(3);
    expect(diff.combinations.retiring.map((entry) => entry.systemPart + entry.apparatus)).toEqual([
      "AnlAlg",
    ]);
    const next = nextCatalogContent(first, extended);
    expect(next.templates.find((template) => template.pattern === "AaaPueNN")?.version).toBe(2);
    expect(next.templates.find((template) => template.pattern === "AaaTemNN")?.version).toBe(1);
    expect(next.combinations.find((entry) => entry.apparatus === "Alg")?.status).toBe("retiring");
    // Wieder in der Datei: wieder aktiv.
    expect(
      diffCatalog(next, catalog).combinations.reactivated.map((entry) => entry.apparatus),
    ).toEqual(["Alg"]);
  });
});

describe("Bibliothek (FA-555)", () => {
  test("Suche «Pumpe» findet AaaPueNN, AaaPue01, SpaPueNN; Kategorie filtert", () => {
    const templates = parsed().templates;
    expect(searchTemplates(templates, "Pumpe").map((template) => template.pattern)).toEqual([
      "AaaPueNN",
      "AaaPue01",
      "SpaPueNN",
    ]);
    expect(
      searchTemplates(templates, "", "Temperatur").map((template) => template.pattern),
    ).toEqual(["AaaTemNN"]);
  });
});

test("PR-06 #242 · Platzhalter RNN normalisieren, R00 in einer B4-Quelldatei melden", () => {
  const result = parseCatalog({
    ...SHEETS,
    hierarchy: [
      ...SHEETS.hierarchy,
      row({ B: "5711-5799", C: "RNN", D: "Raum", F: "Vtl", G: "Ventil" }),
      row({ B: "5711", C: "R00", D: "Raum", F: "Vtl", G: "Ventil" }),
    ],
  });
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(
      result.value.combinations
        .filter((e) => e.plantCodeRange.from === 5711)
        .map((e) => e.systemPart),
    ).toEqual(["R01"]);
    expect(result.value.issues).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("R00") }),
    );
  }
});
