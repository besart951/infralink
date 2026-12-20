import { describe, expect, test } from "vite-plus/test";
import { edePreview } from "../src/index.ts";
import type { EdeObject } from "../src/index.ts";

const input = { gaDevice: "AAA", deviceInstance: 1_500_228, day: "2026-12-20" };
const air: EdeObject = {
  type: "AI",
  objectName: "B015_228_1111_AAA_R03Tmp01_AI01",
  description: "Lüftung; Messwert",
  alarmDefinition: "Alarm = High_Limit = 50,5°C, Low_Limit = -10°C",
  stateText: undefined,
  stateTextReference: undefined,
  notificationClass: 7,
  unit: "°C",
};

describe("Kapitel 6.6, PR-12, T-12 – EDE-Prüfausgabe eines Controllers", () => {
  test("liefert vier aufeinander bezogene Tabellen und trennt die Instanz von der B5-Adresse", () => {
    const result = edePreview({
      ...input,
      objects: [
        air,
        {
          ...air,
          type: "BI",
          instanceNumber: 0,
          objectName: "Schalter_BI01",
          description: "Schalter",
          alarmDefinition: undefined,
          unit: undefined,
          stateTextReference: 1009,
          stateText: "Aus; Ein",
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const { files, proposed } = result.value;
    expect(proposed).toBe(1);
    expect(Object.keys(files).sort()).toEqual([
      "AAA_EDE.csv",
      "AAA_ObjTypes.csv",
      "AAA_StateTexts.csv",
      "AAA_Units.csv",
    ]);
    const rows = files["AAA_EDE.csv"]?.split("\r\n");
    expect(rows?.[5]).toContain("VERSION_OF_LAYOUT;2.3;");
    expect(rows?.[7]?.split(";")).toHaveLength(17);
    expect(rows?.[8]).toBe(
      air.objectName +
        ";1500228;" +
        air.objectName +
        ';0;1;"Lüftung; Messwert";;;;;;50.5;-10;;62;;7',
    );
    expect(rows?.[9]).toBe("Schalter_BI01;1500228;Schalter_BI01;3;0;Schalter;;;;;;;;1009;;;7");
    expect(files["AAA_ObjTypes.csv"]).toContain("0;Analog Input;;\r\n3;Binary Input;;");
    expect(files["AAA_Units.csv"]).toContain("62;degrees-celsius\r\n");
    expect(files["AAA_StateTexts.csv"]).toContain("1009;Aus;Ein\r\n");
  });
  test("reserviert auch spätere manuelle Instanzen, füllt Lücken am Maximum und ändert das Modell nie", () => {
    const objects: Array<EdeObject> = [
      { ...air, objectName: "Z", instanceNumber: 4_194_302 },
      { ...air, objectName: "A", instanceNumber: 1 },
      { ...air, objectName: "B" },
      { ...air, objectName: "C", type: "AV", instanceNumber: 1 },
      { ...air, objectName: "D", type: "AV" },
    ];
    const before = structuredClone(objects);
    const result = edePreview({ ...input, objects });
    expect(objects).toEqual(before);
    expect(result).toEqual(edePreview({ ...input, objects: objects.toReversed() }));
    expect(result.ok && result.value.proposed).toBe(2);
    if (!result.ok) {
      return;
    }
    const data = result.value.files["AAA_EDE.csv"];
    expect(data).toContain("B;1500228;B;0;2;");
    expect(data).toContain("D;1500228;D;2;2;");
    expect(data).toContain("Z;1500228;Z;0;4194302;");
  });
  test.each([
    { gaDevice: "../X" },
    { deviceInstance: undefined },
    { deviceInstance: 4_194_303 },
    { objects: [] },
    { objects: [air, air] },
    { objects: [{ ...air, instanceNumber: -1 }] },
    {
      objects: [
        { ...air, instanceNumber: 2 },
        { ...air, objectName: "andere", instanceNumber: 2 },
      ],
    },
    { objects: [{ ...air, stateText: "Aus; Ein" }] },
    {
      objects: [
        { ...air, stateText: "Aus; Ein", stateTextReference: 12 },
        { ...air, objectName: "andere", stateText: "Ein; Aus", stateTextReference: 12 },
      ],
    },
    { objects: [{ ...air, unit: "unbekannt" }] },
    { objects: [{ ...air, alarmDefinition: "High_Limit = 1 °C, Low_Limit = 0 Foobar" }] },
    { objects: [{ ...air, unit: undefined, alarmDefinition: "Einheit Foobar" }] },
    { objects: [{ ...air, unit: undefined, alarmDefinition: "Einheit: ungültig" }] },
    { objects: [{ ...air, unit: undefined, alarmDefinition: "High_Limit = ??? / Foobar" }] },
    {
      objects: [
        { ...air, unit: undefined, alarmDefinition: "High_Limit = 2 °C\nLow_Limit = 0 Pa" },
      ],
    },
    { objects: [{ ...air, alarmDefinition: "High_Limit = 100 Pa, Low_Limit = 0 Pa" }] },
  ])("bricht bei ungültigen Schlüsseln und widersprüchlichen Zuordnungen ab (%#)", (changes) => {
    expect(edePreview({ ...input, objects: [air], ...changes })).toMatchObject({
      ok: false,
      error: { code: "EDE_INPUT" },
    });
  });
  test.each([
    ["Einheit m³/h", ";;;135"],
    ["Einheit Individuell", ";;;"],
    ["Einheit ???", ";;;"],
    ["Einheit: % rF", ";;;29"],
    ["High_Limit = 1 °C\nLow_Limit = 0 °C", "1;0;;62"],
    ["High_Limit = 1,5°C\r\nLow_Limit = -0,3°C", "1.5;-0.3;;62"],
    ["High_Limit = 2 1/min; Low_Limit = 1 1/min", "2;1;;100"],
    ["Einheit K; High_Limit = 2, Low_Limit = 0", "2;0;;63"],
    ["I/O-Ueberwachung; Alarm = High_Limit = ???, Low_Limit = ??? / m3/h", ";;;135"],
    ["Alarm = High_Limit = 4000 mbar, Low_Limit = -200 mbar", "4000;-200;;134"],
    ["High_Limit = 0, Low_Limit = -3,25", "0;-3.25;;"],
    ["23°C (Vorgabe)", ";;;"],
    ["0 - 100%", ";;;"],
    ["K", ";;;63"],
    ["m²", ";;;0"],
    ["% rF", ";;;29"],
  ])(
    "liest eindeutige Angaben in AN und lässt Platzhalter leer – %s",
    (alarmDefinition, fields) => {
      const result = edePreview({
        ...input,
        objects: [{ ...air, description: "Messung", unit: undefined, alarmDefinition }],
      });
      expect(
        result.ok &&
          result.value.files["AAA_EDE.csv"]?.split("\r\n")[8]?.split(";").slice(11, 15).join(";"),
      ).toBe(fields);
    },
  );
  test("schützt CSV vor Formeln, wahrt Zustandspositionen und gibt jede Nummer nur einmal aus", () => {
    const entry: EdeObject = {
      ...air,
      type: "MV",
      unit: undefined,
      alarmDefinition: undefined,
      description: '=TEST("ä")',
      stateText: "Auto; -; =SUM(2); Ein",
      stateTextReference: 1059,
    };
    const result = edePreview({ ...input, objects: [entry, { ...entry, objectName: "Z" }] });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.files["AAA_EDE.csv"]).toContain('"\'=TEST(""ä"")"');
    expect(result.value.files["AAA_StateTexts.csv"]?.split("\r\n").slice(2)).toEqual([
      "1059;Auto;-;'=SUM(2);Ein",
      "",
    ]);
    expect(result.value.files["AAA_Units.csv"]?.split("\r\n")).toHaveLength(3);
  });
});
