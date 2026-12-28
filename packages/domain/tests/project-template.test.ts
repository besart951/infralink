import { describe, expect, test } from "vite-plus/test";
import type { ProjectTemplate, TemplateObject } from "../src/index.ts";
import {
  asCatalogTemplate,
  checkTemplateObjects,
  mayConfirmProjectTemplates,
  mayEditProjectTemplates,
  nextProjectVariant,
  nextTemplateAddress,
  parseTemplatePattern,
  projectTemplateChanges,
  projectTemplateLabel,
  rebaseProjectTemplate,
  sameTemplateObjects,
} from "../src/index.ts";

/** Ausschnitt aus AaaVerNN (Referenzprojekt 228 1111 00): Betrieb, Störung, Sollwert, Istwert. */
function object(type: TemplateObject["type"], address: number, textFix: string): TemplateObject {
  return {
    type,
    address,
    textFix,
    hwPoints: {},
    gmsVisible: true,
    optional: false,
    responsibility: "P",
  };
}

const catalog = {
  pattern: "AaaVerNN",
  title: "Verdichter",
  version: 3,
  objects: [
    object("BI", 1, "Betrieb"),
    object("BI", 2, "Störung"),
    object("AV", 1, "Sollwert"),
    object("AI", 1, "Istwert"),
  ],
};

const variant: ProjectTemplate = {
  pattern: "AaaVerNN",
  variant: 2,
  title: "Verdichter ohne Sollwert",
  category: "Verdichter",
  systemPart: "Aaa",
  apparatus: "Ver",
  position: "NN",
  revision: 1,
  baseVersion: 3,
  objects: catalog.objects.filter((entry) => entry.type !== "AV" && entry.type !== "AI"),
};

describe("Projektvorlagen (FA-409 bis FA-413)", () => {
  test("Variante ohne AV01 und AI01 zeigt die entfernten Objekte (FA-409, PR-18)", () => {
    expect(projectTemplateChanges(catalog, variant)).toEqual([
      { kind: "removed", address: "AV01" },
      { kind: "removed", address: "AI01" },
    ]);
  });

  test("ohne Basis sind alle Objekte hinzugefügt (FA-411)", () => {
    const ulh: ProjectTemplate = { ...variant, pattern: "AaaUlhNN", baseVersion: undefined };
    expect(projectTemplateChanges(undefined, ulh).map((change) => change.kind)).toEqual([
      "added",
      "added",
    ]);
  });

  test("Varianten zählen ab 2 und werden mit Muster angezeigt (FA-410)", () => {
    expect(nextProjectVariant([])).toBe(2);
    expect(nextProjectVariant([2, 4])).toBe(5);
    expect(projectTemplateLabel("AaaVerNN", 2)).toBe("AaaVerNN · Variante 2");
  });

  test("als Katalogvorlage mit der Revision als Version (ADR 0006)", () => {
    expect(asCatalogTemplate({ ...variant, revision: 4 })).toMatchObject({
      pattern: "AaaVerNN",
      version: 4,
      apparatus: "Ver",
    });
  });

  test("T-09 · freie Adresse derselben Objektart vorschlagen, Lücken am Bereichsende nutzen", () => {
    const last = object("BI", 99, "Letzte Adresse");
    expect(nextTemplateAddress(catalog.objects, "BI")).toBe(3);
    expect(nextTemplateAddress([object("AI", 99, "Anderer Typ")], "BI")).toBe(1);
    expect(nextTemplateAddress([last, ...catalog.objects], "BI")).toBe(3);
    expect(nextTemplateAddress([object("NC", 99, "Meldeklasse")], "NC")).toBe(100);
    expect(
      nextTemplateAddress(
        Array.from({ length: 99 }, (_, i) => object("BI", i + 1, "Belegt")),
        "BI",
      ),
    ).toBeUndefined();
  });

  test("Objekte: eindeutig, Adressbereich, HW-Punkte als Anzahl", () => {
    expect(checkTemplateObjects(variant.objects).ok).toBe(true);
    expect(checkTemplateObjects([])).toEqual({ ok: false, error: { code: "EMPTY" } });
    expect(checkTemplateObjects([object("BI", 1, "a"), object("BI", 1, "b")])).toMatchObject({
      ok: false,
      error: { code: "DUPLICATE_ADDRESS", address: "BI01" },
    });
    expect(checkTemplateObjects([object("AI", 100, "a")])).toMatchObject({
      ok: false,
      error: { code: "ADDRESS_RANGE" },
    });
    expect(checkTemplateObjects([object("NC", 7, "Meldeklasse")]).ok).toBe(true);
    expect(checkTemplateObjects([{ ...object("BO", 1, "a"), hwPoints: { DO: -1 } }])).toMatchObject(
      { ok: false, error: { code: "HW_POINTS" } },
    );
  });
});

describe("Rechte an Projektvorlagen (FA-412, ADR 0006)", () => {
  test("nach Projektphase, nur in offenen Projekten", () => {
    expect(mayEditProjectTemplates("planner", "phase-3", "open")).toBe(true);
    expect(mayEditProjectTemplates("planner", "phase-5", "open")).toBe(false);
    expect(mayEditProjectTemplates("contractor", "phase-5", "open")).toBe(true);
    expect(mayEditProjectTemplates("contractor", "phase-3", "open")).toBe(false);
    expect(mayEditProjectTemplates("owner", "phase-5", "open")).toBe(true);
    expect(mayEditProjectTemplates("owner", "phase-3", "closed")).toBe(false);
    expect(mayEditProjectTemplates("read-only", "phase-3", "open")).toBe(false);
  });

  test("bestätigen nur Bauherr/MTE (PR-18)", () => {
    expect(mayConfirmProjectTemplates("owner")).toBe(true);
    expect(mayConfirmProjectTemplates("tenant-admin")).toBe(true);
    expect(mayConfirmProjectTemplates("planner-admin")).toBe(false);
  });
});

describe("neuere Basis übernehmen (FA-413)", () => {
  test("Basisänderungen gelten, Projektänderungen bleiben", () => {
    const next = {
      ...catalog,
      version: 4,
      objects: [
        object("BI", 1, "Betrieb Verdichter"),
        object("BI", 2, "Störung"),
        object("AV", 1, "Sollwert"),
        object("AI", 1, "Istwert"),
        object("BO", 1, "Freigabe"),
      ],
    };
    const own = [
      object("BI", 1, "Betrieb"),
      object("BI", 2, "Sammelstörung"),
      object("MI", 1, "Stufe"),
    ];
    const rebased = rebaseProjectTemplate(catalog, next, own);
    expect(
      rebased.objects.map((entry) => `${entry.type}${entry.address} ${entry.textFix}`),
    ).toEqual(["BI1 Betrieb Verdichter", "BI2 Sammelstörung", "BO1 Freigabe", "MI1 Stufe"]);
    expect(rebased.kept).toEqual([]);
  });
});

test("Muster einer neuen Vorlage zerlegen (FA-411)", () => {
  expect(parseTemplatePattern("AaaUlhNN")).toEqual({
    ok: true,
    value: { systemPart: "Aaa", apparatus: "Ulh", position: "NN" },
  });
  expect(parseTemplatePattern("R01Ulh01").ok).toBe(true);
  expect(parseTemplatePattern("Ulh").ok).toBe(false);
});

test("gleiche Objekte trotz anderer Schlüsselreihenfolge und HW 0 (ADR 0006)", () => {
  const [first] = variant.objects;
  if (first === undefined) {
    throw new Error("keine Objekte");
  }
  const { responsibility, ...rest } = first;
  const reordered = { ...rest, hwPoints: { ...first.hwPoints, DO: 0 }, responsibility };
  expect(sameTemplateObjects([first], [reordered])).toBe(true);
  expect(sameTemplateObjects([first], [{ ...first, textFix: "anders" }])).toBe(false);
});
