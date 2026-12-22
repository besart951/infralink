import { formatCabinetNumber, MEDIA_PLANT_CODE, parseCabinetNumber } from "./formats.ts";
import type { IwsCode } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import { assertNever } from "./values.ts";
import type { NumberStatus } from "./values.ts";

/**
 * Import der Anlagedatenbank, Blatt «Anlagen aktiv» (FA-202, Pflichtenheft 6.1): Zeilen lesen, zu Schaltschränken
 * gruppieren und gegen den Bestand abgleichen. Fehlerhafte Datensätze werden markiert übernommen; nur was sich nicht
 * speichern lässt, erscheint als Fehler mit Zeilennummer im Prüfbericht.
 */

const COLUMNS = {
  iws: "IWS",
  cabinetNumber: "Schaltschrank_Nr",
  cabinetName: "Schaltschrankbezeichnung",
  cabinetRoom: "R_Nr_S",
  plantNumber: "Anlage_Nr",
  plantName: "Anlagebezeichnung",
  plantRoom: "R_Nr_AN",
  systemPart: "Anlageteil",
  remark: "Bemerkung",
  plantRemark: "Bemerkung_AN",
  hwPoints: "HWDP_SK",
} as const;

const REQUIRED = ["iws", "cabinetNumber", "plantNumber"] as const;

/** Bezeichnungen sind im Schema auf 40 Zeichen begrenzt (B5-Export). */
const NAME_LIMIT = 40;

export type PlantDatabaseRow = {
  /** Zeilennummer in Excel, 1-basiert. */
  readonly row: number;
  readonly iws: string;
  readonly cabinetNumber: string;
  readonly cabinetName: string;
  readonly cabinetRoom: string;
  readonly plantNumber: string;
  readonly plantName: string;
  readonly plantRoom: string;
  /** Bemerkung und HWDP_SK, gehören zum Schaltschrank. */
  readonly remarks: ReadonlyArray<string>;
  /** Anlageteil und Bemerkung_AN, gehören zur Anlage. */
  readonly plantRemarks: ReadonlyArray<string>;
};

export type PlantDatabaseReadError = {
  readonly code: "COLUMNS_MISSING";
  readonly missing: ReadonlyArray<string>;
};

export type ImportError = { readonly row: number; readonly message: string };

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replaceAll(/\s+/g, "_");
}

/** Liest Tabellenzeilen (Zellen als Text); die Kopfzeile darf unter Titelzeilen liegen. */
export function readPlantDatabase(
  table: ReadonlyArray<ReadonlyArray<string>>,
): Result<ReadonlyArray<PlantDatabaseRow>, PlantDatabaseReadError> {
  const wanted = normalizeHeader(COLUMNS.cabinetNumber);
  const headerIndex = table
    .slice(0, 20)
    .findIndex((cells) => cells.some((cell) => normalizeHeader(cell) === wanted));
  const header = (headerIndex < 0 ? [] : (table[headerIndex] ?? [])).map(normalizeHeader);
  const position = (key: keyof typeof COLUMNS): number =>
    header.indexOf(normalizeHeader(COLUMNS[key]));
  const missing = REQUIRED.flatMap((key) => (position(key) < 0 ? [COLUMNS[key]] : []));
  if (missing.length > 0) {
    return err({ code: "COLUMNS_MISSING", missing });
  }
  const rows: Array<PlantDatabaseRow> = [];
  for (const [offset, cells] of table.slice(headerIndex + 1).entries()) {
    const cell = (key: keyof typeof COLUMNS): string => {
      const index = position(key);
      return index < 0 ? "" : (cells[index] ?? "").trim();
    };
    if (cell("cabinetNumber") === "" && cell("plantNumber") === "") {
      continue;
    }
    const hwPoints = cell("hwPoints");
    rows.push({
      row: headerIndex + offset + 2,
      iws: cell("iws"),
      cabinetNumber: cell("cabinetNumber"),
      cabinetName: cell("cabinetName"),
      cabinetRoom: cell("cabinetRoom"),
      plantNumber: cell("plantNumber"),
      plantName: cell("plantName"),
      plantRoom: cell("plantRoom"),
      remarks: [cell("remark"), hwPoints === "" ? "" : `HWDP_SK: ${hwPoints}`].filter(Boolean),
      plantRemarks: [cell("systemPart"), cell("plantRemark")].filter(Boolean),
    });
  }
  return ok(rows);
}

export type ImportedPlant = {
  readonly row: number;
  readonly code: number;
  readonly name: string;
  readonly roomNumber: string | undefined;
  readonly remark: string | undefined;
  /** Markierung im Prüfbericht und am Datensatz, z. B. PR-08. */
  readonly issue: string | undefined;
};

export type ImportedCabinet = {
  readonly row: number;
  readonly buildingGroup: number;
  /** 0 bei «xxx 0000 00 Kein Elektroschema im Archiv FZAG» (Sonderschrank, geklärt am 8.12.2026). */
  readonly firstPlant: number;
  readonly suffix: number;
  readonly name: string;
  readonly roomNumber: string | undefined;
  readonly iws: IwsCode | undefined;
  readonly remark: string | undefined;
  readonly issue: string | undefined;
  readonly plants: ReadonlyArray<ImportedPlant>;
};

function joinIssues(issues: ReadonlyArray<string | undefined>): string | undefined {
  const present = issues.filter((issue): issue is string => issue !== undefined && issue !== "");
  return present.length === 0 ? undefined : present.join("; ");
}

function text(value: string): string | undefined {
  return value === "" ? undefined : value;
}

/** Eine Zeile ohne Umbruch, höchstens 40 Zeichen; gekürzte Namen werden markiert. */
function cleanName(value: string): { readonly name: string; readonly issue: string | undefined } {
  const single = value.replaceAll(/\s*[\r\n]+\s*/g, " ").trim();
  return single.length <= NAME_LIMIT
    ? { name: single, issue: undefined }
    : { name: single.slice(0, NAME_LIMIT).trimEnd(), issue: "Bezeichnung auf 40 Zeichen gekürzt" };
}

function parseIws(value: string): Result<IwsCode | undefined, string> {
  if (value === "") {
    return ok(undefined);
  }
  const match = /^([A-Za-z])\s*0*(\d{1,3})$/.exec(value);
  if (match?.[1] === undefined || match[2] === undefined || Number(match[2]) < 1) {
    return err(`IWS «${value}» ist nicht lesbar`);
  }
  return ok({ letter: match[1].toUpperCase(), number: Number(match[2]) });
}

type CabinetKey = {
  readonly buildingGroup: number;
  readonly firstPlant: number;
  readonly suffix: number;
};

function parseCabinet(
  value: string,
): (CabinetKey & { readonly issue: string | undefined }) | undefined {
  // «xxx 0000 00» (ohne Elektroschema) liest parseCabinetNumber als regulären Sonderschrank.
  const parsed = parseCabinetNumber(value);
  return parsed.ok ? { ...parsed.value, issue: undefined } : undefined;
}

/** Anzeigeform einer Schaltschrank-Nr., auch für den Sonderfall 0000. */
export function cabinetLabel(key: CabinetKey): string {
  return formatCabinetNumber(key);
}

/** Anlage im Import: eindeutig pro Gebäudegruppe, 6500 (Medienschränke) pro Schrank (Nummerierungskatalog 4). */
function plantKey(buildingGroup: number, code: number, cabinet: string): string {
  return code === MEDIA_PLANT_CODE
    ? `${buildingGroup}|${code}|${cabinet}`
    : `${buildingGroup}|${code}`;
}

function plantLabel(buildingGroup: number, code: number): string {
  return `${String(buildingGroup).padStart(3, "0")} ${code}`;
}

type CabinetDraft = {
  row: number;
  key: CabinetKey;
  numberIssue: string | undefined;
  name: string;
  roomNumber: string | undefined;
  iws: IwsCode | undefined;
  iwsIssue: string | undefined;
  remarks: Array<string>;
  plants: Array<ImportedPlant>;
};

/** Gruppiert die Zeilen pro Schaltschrank; die erste nicht leere Angabe gilt. */
export type GroupedPlantDatabase = {
  readonly cabinets: ReadonlyArray<ImportedCabinet>;
  readonly errors: ReadonlyArray<ImportError>;
};

export function groupPlantDatabase(rows: ReadonlyArray<PlantDatabaseRow>): GroupedPlantDatabase {
  const drafts = new Map<string, CabinetDraft>();
  const errors: Array<ImportError> = [];
  for (const row of rows) {
    const cabinetKey = parseCabinet(row.cabinetNumber);
    if (cabinetKey === undefined) {
      errors.push({
        row: row.row,
        message: `Schaltschrank-Nr. «${row.cabinetNumber}» ist nicht lesbar`,
      });
      continue;
    }
    if (cabinetKey.buildingGroup < 1) {
      errors.push({
        row: row.row,
        message: `Gebäudegruppe 000 in «${row.cabinetNumber}» gibt es nicht (001–999)`,
      });
      continue;
    }
    const id = cabinetLabel(cabinetKey);
    let draft = drafts.get(id);
    if (draft === undefined) {
      const iws = parseIws(row.iws);
      draft = {
        row: row.row,
        key: cabinetKey,
        numberIssue: cabinetKey.issue,
        name: "",
        roomNumber: undefined,
        iws: iws.ok ? iws.value : undefined,
        iwsIssue: iws.ok ? undefined : iws.error,
        remarks: [],
        plants: [],
      };
      drafts.set(id, draft);
    }
    if (draft.name === "" && row.cabinetName !== "") {
      draft.name = row.cabinetName;
    }
    draft.roomNumber ??= text(row.cabinetRoom);
    for (const remark of row.remarks) {
      if (!draft.remarks.includes(remark)) {
        draft.remarks.push(remark);
      }
    }
    if (row.plantNumber === "") {
      continue;
    }
    const plantMatch = /^(\d{3})[\s_]?(\d{4})$/.exec(row.plantNumber);
    const code = Number(plantMatch?.[2]);
    if (plantMatch?.[1] === undefined || !Number.isInteger(code) || code < 1000) {
      errors.push({ row: row.row, message: `Anlage-Nr. «${row.plantNumber}» ist nicht lesbar` });
      continue;
    }
    const group = Number(plantMatch[1]);
    if (group !== cabinetKey.buildingGroup) {
      errors.push({
        row: row.row,
        message: `Anlage ${plantLabel(group, code)} gehört nicht zur Gebäudegruppe ${cabinetKey.buildingGroup}`,
      });
      continue;
    }
    // Erst der Bestandsabgleich erkennt, ob wiederholte Zeilen ein gültiges
    // Ziel haben oder jede einzeln als Zuordnungskonflikt zu melden ist.
    const name = cleanName(row.plantName === "" ? plantLabel(group, code) : row.plantName);
    draft.plants.push({
      row: row.row,
      code,
      name: name.name,
      roomNumber: text(row.plantRoom),
      remark: text(row.plantRemarks.join("; ")),
      issue: joinIssues([
        code !== MEDIA_PLANT_CODE && `${plantMatch[1]}${plantMatch[2]}`.includes("0")
          ? "PR-08: Anlagenummer mit Stelle 0"
          : undefined,
        (cabinetKey.firstPlant === MEDIA_PLANT_CODE) === (code === MEDIA_PLANT_CODE)
          ? undefined
          : "Anlage 6500 gehört nur in einen Medienschrank (Nummerierungskatalog 4)",
        name.issue,
      ]),
    });
  }
  const cabinets = [...drafts.values()].map((draft): ImportedCabinet => {
    const name = cleanName(draft.name === "" ? cabinetLabel(draft.key) : draft.name);
    const pseudo = /pseudo/i.test(draft.name) ? "Pseudo SK" : undefined;
    return {
      row: draft.row,
      ...draft.key,
      name: name.name,
      roomNumber: draft.roomNumber,
      iws: draft.iws,
      remark: text(draft.remarks.join("; ")),
      issue: joinIssues([draft.numberIssue, pseudo, draft.iwsIssue, name.issue]),
      plants: draft.plants,
    };
  });
  return { cabinets, errors };
}

/** Bestand des Mandanten, soweit der Abgleich ihn braucht. */
export type ExistingStructure = {
  readonly groups: ReadonlyArray<{ readonly id: string; readonly number: number }>;
  readonly iwsCodes: ReadonlyArray<{
    readonly id: string;
    readonly letter: string;
    readonly number: number;
  }>;
  readonly links: ReadonlyArray<{ readonly buildingGroupId: string; readonly iwsCodeId: string }>;
  readonly cabinets: ReadonlyArray<{
    readonly id: string;
    readonly buildingGroupId: string;
    readonly firstPlant: number;
    readonly suffix: number;
    readonly name: string;
    readonly roomNumber: string | null;
    readonly iwsCodeId: string | null;
    /** Bemerkung aus der Anlagedatenbank; die eigene Bemerkung in InfraLink fasst der Import nicht an. */
    readonly importRemark: string | null;
    readonly importIssue: string | null;
    readonly numberStatus: NumberStatus;
  }>;
  readonly plants: ReadonlyArray<{
    readonly id: string;
    readonly buildingGroupId: string;
    readonly controlCabinetId: string;
    readonly fromPlantDatabase: boolean;
    readonly code: number;
    readonly name: string;
    readonly roomNumber: string | null;
    readonly importRemark: string | null;
    readonly importIssue: string | null;
    readonly numberStatus: NumberStatus;
  }>;
};

export type CabinetPlan =
  | { readonly action: "create"; readonly cabinet: ImportedCabinet }
  | {
      readonly action: "update";
      readonly id: string;
      readonly cabinet: ImportedCabinet;
      readonly changes: ReadonlyArray<string>;
    }
  | { readonly action: "unchanged"; readonly id: string; readonly cabinet: ImportedCabinet };

export type PlantPlan = {
  readonly action: "create" | "update" | "unchanged" | "conflict";
  readonly buildingGroup: number;
  readonly code: number;
  /** Schaltschrank-Nr. aus dem Import, z. B. «228 1111 00». */
  readonly cabinet: string;
  readonly plant: ImportedPlant;
  readonly id: string | undefined;
  readonly changes: ReadonlyArray<string>;
};

/** FA-601. Zuordnungskonflikte und unveränderte Daten zählen nicht als Änderungen. */
export function isPlantDatabaseChange(
  action: PlantPlan["action"] | CabinetPlan["action"],
): boolean {
  switch (action) {
    case "create":
    case "update":
      return true;
    case "unchanged":
    case "conflict":
      return false;
    default:
      return assertNever(action);
  }
}

export type ImportPlan = {
  readonly newGroups: ReadonlyArray<number>;
  readonly newIwsCodes: ReadonlyArray<IwsCode>;
  readonly newLinks: ReadonlyArray<{ readonly buildingGroup: number; readonly iws: IwsCode }>;
  readonly cabinets: ReadonlyArray<CabinetPlan>;
  readonly plants: ReadonlyArray<PlantPlan>;
  /** Im Bestand, aber nicht im Import: wird nicht gelöscht, nur gemeldet. */
  readonly missing: ReadonlyArray<{
    readonly kind: "cabinet" | "plant";
    readonly id: string;
    readonly label: string;
  }>;
  readonly errors: ReadonlyArray<ImportError>;
};

function iwsKey(iws: IwsCode): string {
  return `${iws.letter}${iws.number}`;
}

function same(left: string | null | undefined, right: string | null | undefined): boolean {
  return (left ?? null) === (right ?? null);
}

/**
 * Abgleich nach Pflichtenheft 6.1: Neues wird ergänzt, geänderte Bezeichnungen übernommen, provisorische Nummern
 * bestätigt. Fehlendes wird gemeldet, nicht gelöscht; eine Anlage unter einem anderen Schaltschrank wird nicht
 * verschoben, sondern als Konflikt gemeldet.
 */
export function planPlantDatabaseImport(
  imported: ReadonlyArray<ImportedCabinet>,
  existing: ExistingStructure,
): ImportPlan {
  const groupByNumber = new Map(existing.groups.map((group) => [group.number, group]));
  const groupNumberById = new Map(existing.groups.map((group) => [group.id, group.number]));
  const iwsByKey = new Map(existing.iwsCodes.map((iws) => [iwsKey(iws), iws]));
  const iwsKeyById = new Map(existing.iwsCodes.map((iws) => [iws.id, iwsKey(iws)]));
  const links = new Set(existing.links.map((link) => `${link.buildingGroupId}|${link.iwsCodeId}`));
  const cabinetByLabel = new Map(
    existing.cabinets.flatMap((cabinet) => {
      const group = groupNumberById.get(cabinet.buildingGroupId);
      return group === undefined
        ? []
        : [[cabinetLabel({ ...cabinet, buildingGroup: group }), cabinet] as const];
    }),
  );
  const cabinetLabelById = new Map(
    [...cabinetByLabel].map(([label, cabinet]) => [cabinet.id, label]),
  );
  const plantByKey = new Map<string, ExistingStructure["plants"][number]>(
    existing.plants.flatMap((plant) => {
      const group = groupNumberById.get(plant.buildingGroupId);
      return group === undefined
        ? []
        : [
            [
              plantKey(group, plant.code, cabinetLabelById.get(plant.controlCabinetId) ?? ""),
              plant,
            ] as const,
          ];
    }),
  );

  const newGroups = new Set<number>();
  const newIws = new Map<string, IwsCode>();
  const newLinks = new Map<string, { readonly buildingGroup: number; readonly iws: IwsCode }>();
  const cabinets: Array<CabinetPlan> = [];
  const plants: Array<PlantPlan> = [];
  const errors: Array<ImportError> = [];
  const seenCabinets = new Set<string>();
  const seenPlants = new Map<string, string>();

  for (const cabinet of imported) {
    const group = groupByNumber.get(cabinet.buildingGroup);
    if (group === undefined) {
      newGroups.add(cabinet.buildingGroup);
    }
    if (cabinet.iws !== undefined) {
      const key = iwsKey(cabinet.iws);
      const iws = iwsByKey.get(key);
      if (iws === undefined) {
        newIws.set(key, cabinet.iws);
      }
      if (group === undefined || iws === undefined || !links.has(`${group.id}|${iws.id}`)) {
        newLinks.set(`${cabinet.buildingGroup}|${key}`, {
          buildingGroup: cabinet.buildingGroup,
          iws: cabinet.iws,
        });
      }
    }
    const label = cabinetLabel(cabinet);
    seenCabinets.add(label);
    const current = cabinetByLabel.get(label);
    if (current === undefined) {
      cabinets.push({ action: "create", cabinet });
    } else {
      const changes = [
        same(current.name, cabinet.name) ? undefined : "name",
        same(current.roomNumber, cabinet.roomNumber) ? undefined : "roomNumber",
        cabinet.iws === undefined || iwsKeyById.get(current.iwsCodeId ?? "") === iwsKey(cabinet.iws)
          ? undefined
          : "iwsCode",
        same(current.importRemark, cabinet.remark) ? undefined : "remark",
        same(current.importIssue, cabinet.issue) ? undefined : "importIssue",
        current.numberStatus === "confirmed" ? undefined : "numberStatus",
      ].filter((change): change is string => change !== undefined);
      cabinets.push(
        changes.length === 0
          ? { action: "unchanged", id: current.id, cabinet }
          : { action: "update", id: current.id, cabinet, changes },
      );
    }
    for (const plant of cabinet.plants) {
      const key = plantKey(cabinet.buildingGroup, plant.code, label);
      const firstMention = seenPlants.get(key);
      const existingPlant = plantByKey.get(key);
      // Gültige Wiederholungen desselben Schranks erzeugen genau eine Anlage.
      if (
        firstMention === label &&
        (!existingPlant || existingPlant.controlCabinetId === current?.id)
      ) {
        continue;
      }
      if (firstMention !== undefined && firstMention !== label) {
        errors.push({
          row: plant.row,
          message: `Anlage ${plantLabel(cabinet.buildingGroup, plant.code)} steht schon unter Schaltschrank ${firstMention} (Zeile wird nicht übernommen)`,
        });
        plants.push({
          buildingGroup: cabinet.buildingGroup,
          code: plant.code,
          cabinet: label,
          plant,
          action: "conflict",
          id: undefined,
          changes: [],
        });
        continue;
      }
      seenPlants.set(key, label);
      const base = {
        buildingGroup: cabinet.buildingGroup,
        code: plant.code,
        cabinet: label,
        plant,
      };
      if (existingPlant === undefined) {
        plants.push({ ...base, action: "create", id: undefined, changes: [] });
        continue;
      }
      if (current === undefined || existingPlant.controlCabinetId !== current.id) {
        const where =
          cabinetLabelById.get(existingPlant.controlCabinetId) ?? "einem anderen Schaltschrank";
        errors.push({
          row: plant.row,
          message: `Anlage ${plantLabel(cabinet.buildingGroup, plant.code)} liegt in InfraLink unter Schaltschrank ${where}`,
        });
        plants.push({ ...base, action: "conflict", id: existingPlant.id, changes: [] });
        continue;
      }
      const changes = [
        same(existingPlant.name, plant.name) ? undefined : "name",
        same(existingPlant.roomNumber, plant.roomNumber) ? undefined : "roomNumber",
        same(existingPlant.importRemark, plant.remark) ? undefined : "remark",
        same(existingPlant.importIssue, plant.issue) ? undefined : "importIssue",
        existingPlant.numberStatus === "confirmed" ? undefined : "numberStatus",
        existingPlant.fromPlantDatabase ? undefined : "fromPlantDatabase",
      ].filter((change): change is string => change !== undefined);
      plants.push({
        ...base,
        action: changes.length === 0 ? "unchanged" : "update",
        id: existingPlant.id,
        changes,
      });
    }
  }

  const missing = [
    ...[...cabinetByLabel].flatMap(([label, cabinet]) =>
      seenCabinets.has(label) ? [] : [{ kind: "cabinet" as const, id: cabinet.id, label }],
    ),
    ...[...plantByKey].flatMap(([key, plant]) => {
      if (seenPlants.has(key)) {
        return [];
      }
      const [group = "", code = ""] = key.split("|");
      return [
        { kind: "plant" as const, id: plant.id, label: plantLabel(Number(group), Number(code)) },
      ];
    }),
  ];

  return {
    newGroups: [...newGroups].sort((left, right) => left - right),
    newIwsCodes: [...newIws.values()],
    newLinks: [...newLinks.values()],
    cabinets,
    plants,
    missing,
    errors,
  };
}
