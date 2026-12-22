import { describe, expect, test } from "vite-plus/test";
import type { ExistingStructure, ImportedCabinet } from "../src/plant-database.ts";
import {
  groupPlantDatabase,
  planPlantDatabaseImport,
  readPlantDatabase,
} from "../src/plant-database.ts";

/** Kopfzeile des Blatts «Anlagen aktiv» (Pflichtenheft 6.1). */
const HEADER = [
  "IWS",
  "Schaltschrank_Nr",
  "Schaltschrankbezeichnung",
  "R_Nr_S",
  "Anlage_Nr",
  "Anlagebezeichnung",
  "R_Nr_AN",
  "Anlageteil",
  "Bemerkung",
  "Bemerkung_AN",
  "HWDP_SK",
];

function row(values: Partial<Record<(typeof HEADER)[number], string>>): Array<string> {
  return HEADER.map((column) => values[column] ?? "");
}

/** Referenzprojekt 228 1111 00 (T-01), gekürzt auf drei Anlagen. */
const REFERENCE = [
  ["Export Anlagedatenbank"],
  HEADER,
  row({
    IWS: "B15",
    Schaltschrank_Nr: "228 1111 00",
    Schaltschrankbezeichnung: "Klimazentrale",
    R_Nr_S: "1-125",
    Anlage_Nr: "228 1111",
    Anlagebezeichnung: "Lüftung Halle",
    R_Nr_AN: "1-125",
  }),
  row({
    IWS: "B15",
    Schaltschrank_Nr: "228 1111 00",
    Schaltschrankbezeichnung: "Klimazentrale",
    Anlage_Nr: "228 2111",
    Anlagebezeichnung: "Kälte",
    Bemerkung_AN: "Ersatz 2025",
  }),
  row({
    IWS: "B15",
    Schaltschrank_Nr: "228_1111_00",
    Anlage_Nr: "2285712",
    Anlagebezeichnung: "Sanitär",
  }),
];

describe("Blatt «Anlagen aktiv» lesen (FA-202, Pflichtenheft 6.1)", () => {
  test("findet die Kopfzeile auch unter einer Titelzeile", () => {
    const rows = readPlantDatabase(REFERENCE);
    expect(rows.ok && rows.value).toHaveLength(3);
    expect(rows.ok && rows.value[0]).toMatchObject({
      row: 3,
      iws: "B15",
      cabinetNumber: "228 1111 00",
      plantNumber: "228 1111",
    });
  });

  test("meldet fehlende Spalten", () => {
    expect(readPlantDatabase([["IWS", "Schaltschrank_Nr"]])).toEqual({
      ok: false,
      error: { code: "COLUMNS_MISSING", missing: ["Anlage_Nr"] },
    });
  });
});

describe("Schaltschränke gruppieren", () => {
  test("228 1111 00 mit drei Anlagen, IWS B15 und Bemerkungen", () => {
    const rows = readPlantDatabase(REFERENCE);
    if (!rows.ok) {
      throw new Error("lesen");
    }
    const { cabinets, errors } = groupPlantDatabase(rows.value);
    expect(errors).toEqual([]);
    expect(cabinets).toHaveLength(1);
    expect(cabinets[0]).toMatchObject({
      buildingGroup: 228,
      firstPlant: 1111,
      suffix: 0,
      name: "Klimazentrale",
      roomNumber: "1-125",
      iws: { letter: "B", number: 15 },
      issue: undefined,
    });
    expect(cabinets[0]?.plants.map((plant) => plant.code)).toEqual([1111, 2111, 5712]);
    expect(cabinets[0]?.plants[1]).toMatchObject({ remark: "Ersatz 2025" });
  });

  test("Medienschränke: jeder führt die Anlage 6500 ohne Markierung (Nummerierungskatalog 4)", () => {
    const { cabinets, errors } = groupPlantDatabase([
      {
        ...base,
        row: 8,
        cabinetNumber: "228 6500.01",
        cabinetName: "UV Mieter A",
        plantNumber: "228 6500",
      },
      {
        ...base,
        row: 9,
        cabinetNumber: "228 6500.02",
        cabinetName: "UV Mieter B",
        plantNumber: "228 6500",
      },
    ]);
    expect(errors).toEqual([]);
    expect(
      cabinets.map((cabinet) => cabinet.plants.map((plant) => [plant.code, plant.issue])),
    ).toEqual([[[6500, undefined]], [[6500, undefined]]]);
  });

  test("«xxx 0000 00» ist ein Sonderschrank, «Pseudo SK» wird markiert übernommen", () => {
    const { cabinets, errors } = groupPlantDatabase([
      {
        ...base,
        row: 5,
        cabinetNumber: "228 0000 00",
        cabinetName: "Kein Elektroschema im Archiv FZAG",
        plantNumber: "228 3611",
      },
      { ...base, row: 6, cabinetNumber: "228 4511 00", cabinetName: "Pseudo SK Aussenanlage" },
      { ...base, row: 7, cabinetNumber: "228 4611 00", plantNumber: "228 4601" },
    ]);
    expect(errors).toEqual([]);
    expect(cabinets.map((cabinet) => [cabinet.firstPlant, cabinet.issue])).toEqual([
      [0, undefined],
      [4511, "Pseudo SK"],
      [4611, undefined],
    ]);
    expect(cabinets[2]?.plants[0]).toMatchObject({
      code: 4601,
      issue: "PR-08: Anlagenummer mit Stelle 0",
    });
  });

  test("unlesbare Nummern sind Fehler mit Zeilennummer, nicht still verworfen", () => {
    const { cabinets, errors } = groupPlantDatabase([
      { ...base, row: 9, cabinetNumber: "SK 12" },
      { ...base, row: 10, cabinetNumber: "228 1111 00", plantNumber: "abc" },
      { ...base, row: 11, cabinetNumber: "228 1111 00", plantNumber: "229 1112" },
      { ...base, row: 12, cabinetNumber: "000 1111 00" },
    ]);
    expect(cabinets).toHaveLength(1);
    expect(errors).toEqual([
      { row: 9, message: "Schaltschrank-Nr. «SK 12» ist nicht lesbar" },
      { row: 10, message: "Anlage-Nr. «abc» ist nicht lesbar" },
      { row: 11, message: "Anlage 229 1112 gehört nicht zur Gebäudegruppe 228" },
      { row: 12, message: "Gebäudegruppe 000 in «000 1111 00» gibt es nicht (001–999)" },
    ]);
  });
});

const base = {
  row: 0,
  iws: "B15",
  cabinetNumber: "",
  cabinetName: "Schrank",
  cabinetRoom: "",
  plantNumber: "",
  plantName: "Anlage",
  plantRoom: "",
  remarks: [],
  plantRemarks: [],
};

const IMPORTED: ImportedCabinet = {
  row: 3,
  buildingGroup: 228,
  firstPlant: 1111,
  suffix: 0,
  name: "Klimazentrale",
  roomNumber: "1-125",
  iws: { letter: "B", number: 15 },
  remark: undefined,
  issue: undefined,
  plants: [
    {
      row: 3,
      code: 1111,
      name: "Lüftung",
      roomNumber: "1-125",
      remark: undefined,
      issue: undefined,
    },
    {
      row: 4,
      code: 2111,
      name: "Kälte",
      roomNumber: undefined,
      remark: undefined,
      issue: undefined,
    },
  ],
};

const EMPTY: ExistingStructure = { groups: [], iwsCodes: [], links: [], cabinets: [], plants: [] };

describe("Abgleich planen (Pflichtenheft 6.1)", () => {
  test("leere Datenbank: alles neu und bestätigt", () => {
    const plan = planPlantDatabaseImport([IMPORTED], EMPTY);
    expect(plan.newGroups).toEqual([228]);
    expect(plan.newIwsCodes).toEqual([{ letter: "B", number: 15 }]);
    expect(plan.newLinks).toEqual([{ buildingGroup: 228, iws: { letter: "B", number: 15 } }]);
    expect(plan.cabinets.map((entry) => entry.action)).toEqual(["create"]);
    expect(plan.plants.map((entry) => [entry.code, entry.action])).toEqual([
      [1111, "create"],
      [2111, "create"],
    ]);
    expect(plan.missing).toEqual([]);
  });

  test("erneuter Import: Bezeichnung übernommen, provisorische Nummer bestätigt, Fehlendes gemeldet", () => {
    const existing: ExistingStructure = {
      groups: [{ id: "g", number: 228 }],
      iwsCodes: [{ id: "i", letter: "B", number: 15 }],
      links: [{ buildingGroupId: "g", iwsCodeId: "i" }],
      cabinets: [
        {
          id: "c",
          buildingGroupId: "g",
          firstPlant: 1111,
          suffix: 0,
          name: "Klima alt",
          roomNumber: "1-125",
          iwsCodeId: "i",
          importRemark: null,
          importIssue: null,
          numberStatus: "provisional",
        },
        {
          id: "c2",
          buildingGroupId: "g",
          firstPlant: 1811,
          suffix: 0,
          name: "Weg",
          roomNumber: null,
          iwsCodeId: "i",
          importRemark: null,
          importIssue: null,
          numberStatus: "confirmed",
        },
      ],
      plants: [
        {
          id: "p",
          fromPlantDatabase: true,
          buildingGroupId: "g",
          controlCabinetId: "c",
          code: 1111,
          name: "Lüftung",
          roomNumber: "1-125",
          importRemark: null,
          importIssue: null,
          numberStatus: "confirmed",
        },
      ],
    };
    const plan = planPlantDatabaseImport([IMPORTED], existing);
    expect(plan.newGroups).toEqual([]);
    expect(plan.newLinks).toEqual([]);
    expect(plan.cabinets).toEqual([
      expect.objectContaining({ action: "update", id: "c", changes: ["name", "numberStatus"] }),
    ]);
    expect(plan.plants.map((entry) => [entry.code, entry.action])).toEqual([
      [1111, "unchanged"],
      [2111, "create"],
    ]);
    expect(plan.missing).toEqual([{ kind: "cabinet", id: "c2", label: "228 1811 00" }]);
  });

  test("dieselbe Anlage unter zwei Schaltschränken der Datei ist ein Fehler mit Zeilennummer", () => {
    const second: ImportedCabinet = {
      ...IMPORTED,
      row: 9,
      firstPlant: 3611,
      name: "Andere",
      plants: [
        {
          row: 9,
          code: 2111,
          name: "Kälte",
          roomNumber: undefined,
          remark: undefined,
          issue: undefined,
        },
      ],
    };
    const plan = planPlantDatabaseImport([IMPORTED, second], EMPTY);
    expect(plan.plants.filter((entry) => entry.action === "create")).toHaveLength(2);
    expect(plan.errors).toEqual([
      {
        row: 9,
        message:
          "Anlage 228 2111 steht schon unter Schaltschrank 228 1111 00 (Zeile wird nicht übernommen)",
      },
    ]);
  });

  test("eine Anlage unter einem anderen Schaltschrank wird gemeldet, nicht verschoben", () => {
    const existing: ExistingStructure = {
      ...EMPTY,
      groups: [{ id: "g", number: 228 }],
      cabinets: [
        {
          id: "x",
          buildingGroupId: "g",
          firstPlant: 3611,
          suffix: 0,
          name: "Andere",
          roomNumber: null,
          iwsCodeId: null,
          importRemark: null,
          importIssue: null,
          numberStatus: "confirmed",
        },
      ],
      plants: [
        {
          id: "p2",
          fromPlantDatabase: false,
          buildingGroupId: "g",
          controlCabinetId: "x",
          code: 2111,
          name: "Kälte",
          roomNumber: null,
          importRemark: null,
          importIssue: null,
          numberStatus: "confirmed",
        },
      ],
    };
    const plan = planPlantDatabaseImport([IMPORTED], existing);
    expect(plan.plants.find((entry) => entry.code === 2111)).toMatchObject({ action: "conflict" });
    expect(plan.errors).toEqual([
      { row: 4, message: "Anlage 228 2111 liegt in InfraLink unter Schaltschrank 228 3611 00" },
    ]);
  });
});
