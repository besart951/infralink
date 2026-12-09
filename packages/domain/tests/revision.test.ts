import { describe, expect, test } from "vite-plus/test";
import type { SnapshotObject } from "../src/index.ts";
import {
  compareSnapshots,
  confirmationValue,
  fieldChanges,
  isConfirmed,
  objectAuditChanges,
  objectDeviations,
  revisionCsv,
  revisionLetter,
  suggestRevisionName,
} from "../src/index.ts";

function object(id: string, values: Partial<SnapshotObject> = {}): SnapshotObject {
  return {
    id,
    fieldDevice: "B015_228_2111_BAA_R03Vtl14",
    type: "AO",
    address: 1,
    objectName: `B015_228_2111_BAA_R03Vtl14_AO0${id}`,
    description: "Raum Ventil 1-146 Stellsignal",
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
    responsibility: "P",
    ...values,
  };
}

describe("Revisionen vergleichen (FA-703)", () => {
  test("Rev. A gegen Rev. B: hinzugefügt, entfernt, geändert; Umbenennung bleibt dasselbe Objekt", () => {
    const a = { objects: [object("1"), object("2"), object("3")] };
    const b = {
      objects: [
        object("1", {
          description: "Raum Ventil 1-146 Stellsignal Heizen",
          objectName: "B016_228_2111_BAA_R03Vtl14_AO01",
        }),
        object("3"),
        object("4"),
      ],
    };
    const result = compareSnapshots(a, b);
    expect(result.added.map((entry) => entry.id)).toEqual(["4"]);
    expect(result.removed.map((entry) => entry.id)).toEqual(["2"]);
    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]?.changes.map((change) => change.field)).toEqual([
      "objectName",
      "description",
    ]);
  });

  test("Revisionsbuchstaben und Namensvorschlag", () => {
    expect([0, 1, 25, 26, 27].map(revisionLetter)).toEqual(["A", "B", "Z", "AA", "AB"]);
    expect(suggestRevisionName(0, "release")).toBe("Rev. A Freigabe Phase 3");
    expect(suggestRevisionName(1, "acceptance")).toBe("Rev. B Abnahme");
  });
});

describe("Abweichungen bestätigen (PR-18)", () => {
  test("Bestätigung gilt nur für den gesehenen Wert", () => {
    const confirmations = [
      { objectId: "o1", field: "textFix", value: confirmationValue("Stellsignal Heizen") },
    ];
    expect(isConfirmed(confirmations, "o1", "textFix", "Stellsignal Heizen")).toBe(true);
    expect(isConfirmed(confirmations, "o1", "textFix", "Stellsignal Kuehlen")).toBe(false);
    expect(isConfirmed(confirmations, "o2", "textFix", "Stellsignal Heizen")).toBe(false);
  });
});

describe("Änderungshistorie pro Objekt (FA-704)", () => {
  test("nur geänderte Felder mit Alt und Neu", () => {
    const changes = objectAuditChanges(
      object("1"),
      object("1", { notificationClass: 98, gmsVisible: false }),
    );
    expect(changes).toEqual([
      { field: "notificationClass", from: "", to: "98" },
      { field: "gmsVisible", from: "true", to: "false" },
    ]);
  });
});

describe("Vergleich nach jsonb (FA-703)", () => {
  test("andere Reihenfolge der HW-Punkte ist keine Änderung", () => {
    const stored = object("1", { hwPoints: { AI: 0, AO: 1, DI: 0, DO: 0 } });
    expect(compareSnapshots({ objects: [stored] }, { objects: [object("1")] }).changed).toEqual([]);
    expect(
      compareSnapshots(
        { objects: [stored] },
        { objects: [object("1", { hwPoints: { AO: 2 } })] },
      ).changed[0]?.changes.map((change) => change.field),
    ).toEqual(["hwPoints"]);
  });
});

describe("Abweichungen beim Prüfen (PR-18)", () => {
  const base = {
    type: "AO" as const,
    address: 1,
    objectName: "B015_228_2111_BAA_R03Vtl14_AO01",
    description: "Raum Ventil 1-146 Stellsignal",
    textFix: "Stellsignal",
    hwPoints: { AO: 1 },
    gmsVisible: false,
    responsibility: "P" as const,
  };

  test("überschriebenes Feld ist offen, bis der aktuelle Wert bestätigt ist", () => {
    const object = { ...base, origin: "template" as const, overrides: ["gmsVisible" as const] };
    const [open] = objectDeviations("o1", "Vtl14", object, []);
    expect(open).toMatchObject({ field: "gmsVisible", display: "false", confirmed: false });
    const confirmed = objectDeviations("o1", "Vtl14", object, [
      { objectId: "o1", field: "gmsVisible", value: open?.value ?? "" },
    ]);
    expect(confirmed[0]?.confirmed).toBe(true);
    const changed = objectDeviations("o1", "Vtl14", { ...object, gmsVisible: true }, [
      { objectId: "o1", field: "gmsVisible", value: open?.value ?? "" },
    ]);
    expect(changed[0]?.confirmed).toBe(false);
  });

  test("Bestätigung eines eigenen Objekts ohne Grösse bleibt wie vor ihrer Einführung (PR-18)", () => {
    const custom = { ...base, origin: "custom" as const, overrides: [] };
    const [plain] = objectDeviations("o3", "Vtl14", custom, []);
    // Der gespeicherte Wert alter Bestätigungen kennt kein Feld «size».
    expect(plain?.value).not.toContain('"size"');
    const [sized] = objectDeviations("o3", "Vtl14", { ...custom, size: "KVS 50" }, []);
    expect(sized?.value).toContain('"size":"KVS 50"');
  });

  test("eigenes Objekt gilt als Ganzes; ohne Abweichung keine Einträge", () => {
    const custom = { ...base, origin: "custom" as const, overrides: [] };
    const [entry] = objectDeviations("o2", "Vtl14", custom, []);
    expect(entry?.field).toBe("custom");
    const renamed = objectDeviations("o2", "Vtl14", { ...custom, unit: "°C" }, [
      { objectId: "o2", field: "custom", value: entry?.value ?? "" },
    ]);
    expect(renamed[0]?.confirmed).toBe(false);
    expect(
      objectDeviations("o3", "Vtl14", { ...base, origin: "template", overrides: [] }, []),
    ).toEqual([]);
  });
});

describe("CSV einer Revision (Pflichtenheft 6.5)", () => {
  test("Semikolon, sortiert, reproduzierbar, Formeln entschärft", () => {
    const snapshot = {
      objects: [
        object("2", { remark: "=SUMME(A1)", description: 'Text; mit "Zeichen"' }),
        object("1", { alarmDefinition: "-5", stateText: "-Aus", bmk: "-1+1" }),
      ],
    };
    const csv = revisionCsv(snapshot);
    const lines = csv.split("\r\n");
    expect(lines[0]?.split(";")).toHaveLength(20); // mit Grösse pro Objekt (Pflichtenheft 3.2)
    expect(lines[1]).toContain("B015_228_2111_BAA_R03Vtl14_AO01;AO;1;");
    expect(lines[1]).toContain(";'-Aus;");
    expect(lines[1]).toContain(";-5;");
    expect(lines[1]).toContain(";'-1+1;");
    expect(lines[2]).toContain(';"Text; mit ""Zeichen""";');
    expect(lines[2]).toContain(";'=SUMME(A1);");
    expect(revisionCsv({ objects: [...snapshot.objects].reverse() })).toBe(csv);
  });
});

describe("Revisionen vor der Grösse pro Objekt", () => {
  test("fehlende Grösse gilt als leer, nicht als Änderung", () => {
    const old = object("1", {});
    const { size: _size, ...withoutSize } = old;
    const current = { ...old, size: null };
    expect(fieldChanges(withoutSize, current)).toEqual([]);
    expect(fieldChanges(withoutSize, { ...old, size: "KVS 50" })).toEqual([
      { field: "size", from: null, to: "KVS 50" },
    ]);
  });
});
