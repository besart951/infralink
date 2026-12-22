import { describe, expect, test } from "vite-plus/test";
import type { DeviceDetailDto } from "../../api/device-queries.ts";
import type { DraftField } from "./device-draft.ts";
import {
  changedPlaceholders,
  missingDraftTarget,
  deviceKey,
  objectKey,
  ownValue,
  draftRowOf,
  optionalKey,
  parseNc,
  placeholderKey,
  saveBodyOf,
} from "./device-draft.ts";

import { DEVICE, detail, object } from "./device.fixture.ts";

function changes(entries: ReadonlyArray<[string, ReadonlyArray<[DraftField, string]>]>) {
  return new Map(entries.map(([key, fields]) => [key, new Map(fields)]));
}

describe("Speicherstand aus dem Entwurf (FA-554)", () => {
  test("PR-16 #231 – Raumnummer separat ändern und leeren, Text und Objekte bewahren", () => {
    const original = saveBodyOf(detail, detail.device.version, new Map());
    const edit = (number: string) =>
      saveBodyOf(
        detail,
        original.version,
        changes([[deviceKey(DEVICE), [["roomNumber", number]]]]),
      );
    expect(edit(" 1-148 ")).toEqual({ ...original, roomNumber: "1-148" });
    expect(edit("  ")).toEqual({ ...original, roomNumber: null });
  });

  test("FA-708: fehlende Objekte und geleerte Platzhalter bleiben im Entwurf erkennbar", () => {
    const key = placeholderKey(DEVICE, "AO01", "remark");
    expect(changedPlaceholders(DEVICE, [key, placeholderKey("anderes", "AO01", "remark")])).toEqual(
      [{ address: "AO01", field: "remark" }],
    );
    expect(missingDraftTarget(detail, [objectKey(DEVICE, "entfernt")])).toBe(true);
    expect(missingDraftTarget(detail, [deviceKey(DEVICE), key])).toBe(false);
  });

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

  test("FA-505/506: Leerwert, Ableitung und Geschwister mit eigenen Werten", () => {
    const first = object({
      textIndividual: "Import",
      alarmDefinition: "Alarm",
      overrides: ["textIndividual", "alarmDefinition"],
    });
    const sibling = object({
      id: "other",
      address: 2,
      textIndividual: "Alt",
      alarmDefinition: "Limit",
      overrides: ["textIndividual", "alarmDefinition"],
    });
    const custom = object({
      id: "own",
      type: "BV",
      origin: "custom",
      textIndividual: "Eigen",
      alarmDefinition: "Hand",
    });
    const current = { ...detail, objects: [first, sibling, custom] };
    const row = draftRowOf(first, false, detail);
    expect(row.objectText).toBe(ownValue("Import"));
    const save = (value: string) =>
      saveBodyOf(
        current,
        4,
        changes([
          [
            objectKey(DEVICE, first.id),
            [
              ["objectText", value],
              ["alarmDefinition", value],
            ],
          ],
        ]),
      );
    const blank = save(ownValue(""));
    expect(blank.objectValues["AO01"]).toMatchObject({ textIndividual: "", alarmDefinition: null });
    expect(blank.objectValues["AO02"]).toMatchObject({
      textIndividual: "Alt",
      alarmDefinition: "Limit",
    });
    expect(blank.customObjects[0]).toMatchObject({
      textIndividual: "Eigen",
      alarmDefinition: "Hand",
    });
    expect(save("").objectValues["AO01"]).toMatchObject({
      textIndividual: null,
      alarmDefinition: undefined,
    });
    expect(save(ownValue("=123")).objectValues["AO01"]).toMatchObject({
      textIndividual: "=123",
      alarmDefinition: "=123",
    });
  });

  test("FA-506/510/511: getrennte BMK, Bemerkungen und GMS-Sichtbarkeit im Entwurf", () => {
    const first = object({ bmk: "Alt", remark: "Import" });
    const sibling = object({
      id: "second",
      address: 2,
      bmk: "Y2",
      gmsVisible: false,
      remark: "Süd",
    });
    const current = {
      ...detail,
      device: { ...detail.device, bmk: "Gerät" },
      objects: [first, sibling],
    };
    const saved = saveBodyOf(
      current,
      4,
      changes([
        [
          objectKey(DEVICE, first.id),
          [
            ["bmk", "Y1"],
            ["remark", ownValue("Nord")],
            ["gmsVisible", "false"],
          ],
        ],
      ]),
    );
    expect(saved.bmk).toBe("Gerät");
    expect(saved.objectValues["AO01"]).toMatchObject({
      bmk: "Y1",
      remark: "Nord",
      gmsVisible: false,
    });
    expect(saved.objectValues["AO02"]).toMatchObject({
      bmk: "Y2",
      remark: "Süd",
      gmsVisible: false,
    });
    const reset = saveBodyOf(
      current,
      4,
      changes([
        [
          objectKey(DEVICE, first.id),
          [
            ["bmk", ""],
            ["remark", ""],
          ],
        ],
      ]),
    );
    expect(reset.objectValues["AO01"]).toMatchObject({ bmk: null, remark: undefined });
  });

  test("FA-508/511: Platzhalter wirken nur auf die abgeleitete Bemerkung", () => {
    const current = {
      ...detail,
      device: { ...detail.device, placeholderValues: { AO01: { remark: ["Nord"] } } },
      templateValues: { AO01: { remarkPattern: "Gruppe ???" } },
      objects: [object({ remark: "Gruppe Nord" })],
    };
    const update = changes([[placeholderKey(DEVICE, "AO01", "remark"), [["placeholder", "Süd"]]]]);
    const inherited = saveBodyOf(current, 4, update);
    expect(inherited.objectValues["AO01"]?.remark).toBeUndefined();
    expect(inherited.placeholderValues).toEqual({ AO01: { remark: ["Süd"] } });
    for (const remark of ["", null, "Eigene ???"]) {
      const saved = saveBodyOf({ ...current, objects: [object({ remark })] }, 4, update);
      expect(saved.objectValues["AO01"]?.remark).toBe(remark);
    }
  });

  test("Meldeklasse: leer, Zahl oder ungültig", () => {
    expect(parseNc(" ")).toBeNull();
    expect(parseNc("98")).toBe(98);
    expect(parseNc("9a")).toBeUndefined();
    expect(parseNc("300")).toBeUndefined();
    expect(parseNc("1e2")).toBeUndefined();
    expect(parseNc("0x10")).toBeUndefined();
    expect(parseNc("007")).toBe(7);
  });
});
