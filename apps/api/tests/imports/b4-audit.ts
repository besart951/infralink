import { createHash } from "node:crypto";
import type { B5Issue, CatalogIssue, Table } from "@infralink/domain";
import {
  canonicalSystemPart,
  CATALOG_SHEET_NAMES,
  columnIndex,
  findB4Combination,
  ok,
  readB4Hierarchy,
  readB5ControllerSheet,
} from "@infralink/domain";
import { readWorkbookSheet, readSheetsStartingWith } from "../../src/imports/workbook.ts";
import type { compareSheets } from "./b5-comparison.ts";

type Differences = ReturnType<typeof compareSheets>["differences"];

function hierarchy(rows: Table) {
  const issues: Array<CatalogIssue> = [];
  const parsed = readB4Hierarchy(rows, issues);
  if (!parsed.ok) {
    return parsed;
  }
  const combinations = parsed.value.combinations.map((entry) => ({
    ...entry,
    status: "active" as const,
  }));
  return ok({
    ranges: parsed.value.ranges,
    combinations,
    summary: {
      sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
      combinations: combinations.length,
      issues,
    },
  });
}

type Group = {
  range: string;
  systemPart: string;
  apparatus: string;
  devices: number;
  objects: number;
  trueToFalse: number;
  globalMatches: number;
  knownInSourceRange: number;
  reported: number;
};

/** T-02 zählt Geräte und Kombinationen, T-03 tatsächliche Wertwechsel auf Objektzeilen. */
export function auditB4(
  sheets: ReadonlyArray<{ name: string; rows: Table }>,
  tables: { sourceRows: Table; masterRows: Table; exportedRows: Table },
  issues: ReadonlyArray<B5Issue>,
  differences: Differences,
) {
  const { sourceRows, masterRows, exportedRows } = tables;
  const embedded = hierarchy(sourceRows);
  const project = hierarchy(masterRows);
  if (!embedded.ok || !project.ok) {
    return null;
  }
  const source = embedded.value;
  const master = project.value;
  // Die Referenzformeln suchen L ohne Bereichsfilter in I7:I584 bzw. I7:I585.
  // Die gemeinsame Teilmenge belegt Treffer unabhängig von der verwendeten Obergrenze.
  const globalKeys = new Set(sourceRows.slice(6, 584).map((row) => row[columnIndex("I")]));
  const changes = new Set(
    differences.flatMap((diff) =>
      diff.kind === "value" &&
      diff.column === "M" &&
      diff.original === true &&
      diff.exported === false
        ? [diff.sheet + ":" + diff.originalLine]
        : [],
    ),
  );
  const reported = new Set(
    issues.flatMap((issue) =>
      issue.message.includes("(PR-06)") ? [issue.sheet + ":" + issue.row] : [],
    ),
  );
  const groups = new Map<string, Group>();
  const rangeChanges = [];
  let missingPlant = 0;
  let unknown = 0;
  let affected = 0;
  let unknownRows = 0;
  let affectedRows = 0;
  let unmatched = 0;
  for (const { name, rows } of sheets) {
    const { controller } = readB5ControllerSheet(name, rows);
    // Unabhängig vom Zusammenführen im Parser auch die Quellzeilen jeder Kombination zählen.
    const heads = new Map(controller.devices.map((d) => [d.name, d]));
    const affectedNames = new Set<string>();
    const unknownNames = new Set<string>();
    for (const [index, data] of rows.entries()) {
      const key = (data[1] ?? "").trim();
      const head = heads.get(key);
      if (index < 18 || !head || /^Optional\b/.test((data[2] ?? "").trim())) {
        continue;
      }
      const unknownHere = !findB4Combination(
        master.combinations,
        head.plant,
        (data[columnIndex("N")] ?? "").trim(),
        (data[columnIndex("O")] ?? "").trim(),
      ).ok;
      if (unknownHere) {
        unknownRows++;
        unknownNames.add(key);
      }
      const expected =
        unknownHere || (index + 1 === head.row && !/^\d{4}$/.test(key.split("_")[2] ?? ""));
      if (expected) {
        affectedRows++;
        affectedNames.add(key);
      }
      if (expected !== reported.has(name + ":" + (index + 1))) {
        unmatched++;
      }
    }
    affected += affectedNames.size;
    unknown += unknownNames.size;
    for (const device of controller.devices) {
      const { plant, apparatus } = device;
      const systemPart = canonicalSystemPart(device.systemPart);
      const missing = !/^\d{4}$/.test(device.name.split("_")[2] ?? "");
      const rangeFor = (catalog: typeof master) => {
        const match = findB4Combination(catalog.combinations, plant, systemPart, apparatus);
        if (!match.ok) {
          return null;
        }
        const { from, to } = match.value.plantCodeRange;
        return from + "-" + to;
      };
      const inMaster = rangeFor(master);
      const inSource = rangeFor(source);
      const known = inMaster !== null;
      const inExport = exportedRows.flatMap(([from, to, part, , code]) =>
        part === systemPart && code === apparatus && Number(from) <= plant && plant <= Number(to)
          ? [from + "-" + to]
          : [],
      );
      const exportedRange = inExport[0] ?? null;
      if (inSource !== exportedRange || inMaster !== exportedRange || inExport.length > 1) {
        rangeChanges.push({ sheet: name, line: device.row, inSource, inMaster, inExport });
      }
      const flagged = reported.has(name + ":" + device.row);
      if (missing) {
        missingPlant++;
      }
      if (known) {
        continue;
      }
      const block = master.ranges.find(({ from, to }) => from <= plant && plant <= to);
      const range = block ? block.from + "-" + block.to : String(plant);
      const key = [range, systemPart, apparatus].join("|");
      const group = groups.get(key) ?? {
        range,
        systemPart,
        apparatus,
        devices: 0,
        objects: 0,
        trueToFalse: 0,
        globalMatches: 0,
        knownInSourceRange: 0,
        reported: 0,
      };
      group.devices++;
      if (flagged) {
        group.reported++;
      }
      if (inSource) {
        group.knownInSourceRange++;
      }
      for (const object of device.objects) {
        group.objects++;
        if (changes.has(name + ":" + object.row)) {
          group.trueToFalse++;
        }
        const code = rows[object.row - 1]?.[columnIndex("L")];
        if (code && globalKeys.has(code)) {
          group.globalMatches++;
        }
      }
      groups.set(key, group);
    }
  }
  return {
    rangeChanges,
    source: source.summary,
    master: master.summary,
    affected,
    affectedRows,
    unknownRows,
    unknown,
    missingPlant,
    reported: reported.size,
    unmatched,
    trueToFalse: changes.size,
    groups: [...groups.values()],
  };
}

export async function auditReference(
  original: Buffer,
  master: Buffer,
  exported: Buffer,
  issues: ReadonlyArray<B5Issue>,
  differences: Differences,
) {
  const sheets = await readSheetsStartingWith(original, "Projekt Controller");
  const source = await readWorkbookSheet(original, CATALOG_SHEET_NAMES.hierarchy);
  const project = await readWorkbookSheet(master, CATALOG_SHEET_NAMES.hierarchy);
  const target = await readWorkbookSheet(exported, CATALOG_SHEET_NAMES.designations);
  if (!target.ok || !sheets.ok || !source.ok || !project.ok) {
    // Der B–BG-Bericht bleibt auch bei fehlender Beilage verfügbar. T-02 kann dann nicht bestehen.
    return null;
  }
  return auditB4(
    sheets.value,
    { sourceRows: source.value, masterRows: project.value, exportedRows: target.value },
    issues,
    differences,
  );
}
