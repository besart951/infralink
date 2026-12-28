import { describe, expect, test } from "vite-plus/test";
import { edeDelivery, edePreview, edeRights } from "../src/index.ts";
import type { EdeObject, InstanceProof, InstanceObject } from "../src/index.ts";

const deviceInstance = 1_500_228;
const sensor: EdeObject = {
  objectName: "B015_228_1111_AAA_AblTem01_AI01",
  description: "Zuluft; Temperatur",
  type: "AI",
  instanceNumber: 27,
  stateText: undefined,
  stateTextReference: undefined,
  notificationClass: undefined,
  alarmDefinition: undefined,
  unit: "°C",
};
const mode: EdeObject = {
  ...sensor,
  objectName: "B015_228_1111_AAA_AnlSch01_MV01",
  description: "Betriebswahl",
  type: "MV",
  stateText: "Aus; Kühlen; Heizen",
  stateTextReference: 7,
  unit: undefined,
};
const input = { gaDevice: "AAA", deviceInstance, day: "2026-12-27", objects: [mode, sensor] };
const objects: Array<InstanceObject> = input.objects.map((o, i) => ({
  id: String(i + 1),
  objectName: o.objectName,
  type: o.type,
  instanceNumber: o.instanceNumber ?? null,
}));
const proofs = new Map<string, InstanceProof & { readonly version: number }>();
for (const item of objects) {
  proofs.set(item.id, {
    deviceInstance,
    version: Number(item.id),
    assignment: {
      objectId: item.id,
      sourceName: item.objectName,
      targetName: item.objectName,
      type: item.type,
      instanceNumber: 27,
      position: 1,
      previous: null,
      reason: null,
    },
  });
}
const book = { controller: "AAA", deviceInstance, objects, proofs };

describe("FA-824 · T-33 · Lieferung zum GMS-Importtest", () => {
  test("nur Bauherrschaft darf freigeben. Berechtigte Projektbearbeiter dürfen vorbereiten", () => {
    expect(edeRights("planner", "draft")).toEqual({ prepare: true, release: false });
    expect(edeRights("contractor-admin", "draft").prepare).toBe(false);
    expect(edeRights("contractor", "execution-phase-5")).toEqual({ prepare: true, release: false });
    expect(edeRights("owner", "accepted")).toEqual({ prepare: true, release: true });
    expect(edeRights("tenant-admin", "draft").release).toBe(true);
    expect(edeRights("read-only", "draft")).toEqual({ prepare: false, release: false });
  });
  test("vier unveränderte Tabellen mit Beleg und Soll je Objekt, Typen teilen die Nummer 27", () => {
    const result = edeDelivery(input, book);
    if (!result.ok) {
      throw Error(result.error.message);
    }
    expect(result.value.format).toMatchObject({
      layout: "2.3",
      edition: 1,
      encoding: "utf8",
      delimiter: ";",
      status: "proposal",
    });
    const control = edePreview(input);
    if (!control.ok) {
      throw Error(control.error.message);
    }
    expect(result.value.files).toEqual(control.value.files);
    expect(Object.keys(result.value.files)).toHaveLength(4);
    expect(result.value.assignments).toEqual([
      {
        objectId: "2",
        importVersion: 2,
        objectName: sensor.objectName,
        type: "AI",
        instanceNumber: 27,
        stateTexts: [],
        unitCode: 62,
      },
      {
        objectId: "1",
        importVersion: 1,
        objectName: mode.objectName,
        type: "MV",
        instanceNumber: 27,
        stateTexts: ["Aus", "Kühlen", "Heizen"],
        unitCode: null,
      },
    ]);
    expect(result.value.files["AAA_StateTexts.csv"]).toContain("7;Aus;Kühlen;Heizen");
    expect(result.value.files["AAA_EDE.csv"]).toContain("0;27;");
  });
  test("Vorschläge, fehlende Belege und Änderungen an Zuordnungen sperren die Lieferung", () => {
    const unbound = { ...input, objects: [mode, { ...sensor, instanceNumber: undefined }] };
    expect(edePreview(unbound)).toMatchObject({ ok: true, value: { proposed: 1 } });
    for (const source of [
      unbound,
      { ...input, objects: [sensor] },
      { ...input, deviceInstance: 200 },
      { ...input, gaDevice: "BAA" },
      { ...input, objects: [mode, { ...sensor, instanceNumber: 8 }] },
    ]) {
      expect(edeDelivery(source, book)).toMatchObject({ ok: false });
    }
    expect(edeDelivery(input, { ...book, proofs: new Map() })).toMatchObject({ ok: false });
    expect(
      edeDelivery(input, { ...book, objects: objects.map((o) => ({ ...o, id: "neu" })) }),
    ).toMatchObject({ ok: false });
    expect(edeDelivery(input, { ...book, deviceInstance: 12 })).toMatchObject({ ok: false });
  });
  test("das Soll folgt auch bei B2-Sonderzeichen der tatsächlichen exportierten Zelle", () => {
    const result = edeDelivery(
      { ...input, objects: [sensor, { ...mode, stateText: "=1+1; -; Zurück" }] },
      book,
    );
    if (!result.ok) {
      throw Error(result.error.message);
    }
    expect(result.value.assignments[1]?.stateTexts).toEqual(["'=1+1", "-", "Zurück"]);
    expect(result.value.files["AAA_StateTexts.csv"]).toContain("7;'=1+1;-;Zurück");
  });
});
