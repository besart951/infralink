import { describe, expect, test } from "vite-plus/test";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import type { DraftField } from "./device-draft.ts";
import {
  deviceKey,
  objectKey,
  optionalKey,
  parseNc,
  placeholderKey,
  saveBodyOf,
} from "./device-draft.ts";

const DEVICE = "00000000-0000-4000-8000-000000000001";

function object(values: Partial<ObjectRowDto>): ObjectRowDto {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    fieldDeviceId: DEVICE,
    type: "AO",
    address: 1,
    objectName: "B015_228_2111_BAA_R03Vtl32_AO01",
    description: "Raum Ventil 1-146 Stellsignal",
    textFix: "Stellsignal",
    textIndividual: null,
    stateText: null,
    notificationClass: null,
    alarmDefinition: null,
    refObject: null,
    hwPoints: { DO: 0, AO: 1, DI: 0, AI: 0 },
    gmsVisible: true,
    bmk: null,
    unit: "%",
    remark: null,
    instanceNumber: null,
    size: null,
    responsibility: "P",
    origin: "template",
    overrides: [],
    version: 1,
    ...values,
  };
}

/** R03Vtl32 aus T-04 mit Stellsignal, ausgeschalteter Rückmeldung und einem eigenen Objekt. */
const detail: DeviceDetailDto = {
  device: {
    id: DEVICE,
    controllerId: "00000000-0000-4000-8000-0000000000c1",
    catalogVersionId: "00000000-0000-4000-8000-0000000000d1",
    name: "B015_228_2111_BAA_R03Vtl32",
    plantId: "00000000-0000-4000-8000-0000000000e1",
    plantCode: 2111,
    mstpDeviceId: null,
    systemPart: "R03",
    apparatus: "Vtl",
    position: 32,
    roomNumber: "1-146",
    textIndividual: "1-146",
    bmk: null,
    responsibility: "P",
    templatePattern: "AaaVtlNN",
    templateVersion: 1,
    projectTemplateId: null,
    enabledOptionals: [],
    placeholderValues: {},
    specification: {},
    version: 4,
  },
  objects: [
    object({}),
    object({
      id: "00000000-0000-4000-8000-0000000000a2",
      type: "BV",
      address: 5,
      textFix: "Sperre",
      origin: "custom",
    }),
  ],
  templateValues: {},
  optionals: [{ address: "AI01", textFix: "Rueckmeldung", group: "(Optional Rueckmeldung)" }],
  openPlaceholders: [],
  findings: [],
  update: null,
  canEdit: ["structure", "p-object", "u-object"],
};

function changes(entries: ReadonlyArray<[string, ReadonlyArray<[DraftField, string]>]>) {
  return new Map(entries.map(([key, fields]) => [key, new Map(fields)]));
}

describe("Speicherstand aus dem Entwurf (FA-554)", () => {
  test("ohne Änderung bleibt alles, eigene Objekte gehen mit", () => {
    const body = saveBodyOf(detail, 4, new Map());
    expect(Object.keys(body.objectValues)).toEqual(["AO01"]);
    expect(body.customObjects).toMatchObject([{ type: "BV", address: 5, textFix: "Sperre" }]);
    expect(body).toMatchObject({ version: 4, position: 32, enabledOptionals: [] });
  });

  test("Text, Zustandstext, NC und eingeschaltete Option übernehmen; Basisversion bleibt", () => {
    const body = saveBodyOf(
      detail,
      3,
      changes([
        [
          objectKey(DEVICE, "00000000-0000-4000-8000-0000000000a1"),
          [
            ["textFix", "Stellsignal Heizen"],
            ["stateText", "Zu; Auf"],
            ["nc", "98"],
          ],
        ],
        [optionalKey(DEVICE, "AI01"), [["active", "true"]]],
      ]),
    );
    expect(body.version).toBe(3);
    expect(body.enabledOptionals).toEqual(["AI01"]);
    expect(body.objectValues["AO01"]).toMatchObject({
      textFix: "Stellsignal Heizen",
      stateText: "Zu; Auf",
      notificationClass: 98,
    });
  });

  test("eigenes Objekt ausschalten entfernt es", () => {
    const body = saveBodyOf(
      detail,
      4,
      changes([[objectKey(DEVICE, "00000000-0000-4000-8000-0000000000a2"), [["active", "false"]]]]),
    );
    expect(body.customObjects).toEqual([]);
  });

  test("Text individuell, BMK und Platzhalterwerte aus dem Entwurf (FA-505, FA-508, FA-511)", () => {
    const body = saveBodyOf(
      detail,
      4,
      changes([
        [
          deviceKey(DEVICE),
          [
            ["textIndividual", " "],
            ["bmk", "1020Y2"],
          ],
        ],
        [placeholderKey(DEVICE, "AO01", "alarmDefinition"), [["placeholder", "150°C; 5 K"]]],
      ]),
    );
    expect(body).toMatchObject({
      textIndividual: null,
      bmk: "1020Y2",
      placeholderValues: { AO01: { alarmDefinition: ["150°C", "5 K"] } },
    });
  });

  test("ohne Abweichung folgen Text individuell und Alarm dem Gerät; leerer Platzhalter ist wieder offen", () => {
    const withValues: DeviceDetailDto = {
      ...detail,
      device: { ...detail.device, placeholderValues: { AO01: { alarmDefinition: ["150°C"] } } },
      objects: [object({ textIndividual: "1-146", alarmDefinition: "High_Limit = 150°C" })],
    };
    const body = saveBodyOf(
      withValues,
      4,
      changes([[placeholderKey(DEVICE, "AO01", "alarmDefinition"), [["placeholder", " "]]]]),
    );
    expect(body.objectValues["AO01"]).toMatchObject({ textIndividual: null });
    expect(body.objectValues["AO01"]?.alarmDefinition).toBeUndefined();
    expect(body.placeholderValues).toEqual({ AO01: {} });
  });

  test("Meldeklasse: leer, Zahl oder ungültig", () => {
    expect(parseNc(" ")).toBeNull();
    expect(parseNc("98")).toBe(98);
    expect(parseNc("9a")).toBeUndefined();
    expect(parseNc("300")).toBeUndefined();
  });
});
