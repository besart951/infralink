import type { CatalogContent } from "./catalog-diff.ts";
import { CATALOG_SHEET_NAMES } from "./catalog-import.ts";
import {
  B5_FIRST_DATA_ROW,
  B5_BLOCK_LABELS,
  b5PlantBlock,
  hasB5MasterHeader,
  B5_LAST_COLUMN,
  TYPE_COLUMNS,
  columnIndex,
  b5ControllerRows,
  b5SheetName,
  catalogSheets,
} from "./b5.ts";
import type { B5Cell, B5Row, B5Controller } from "./b5.ts";

type Raw = ReadonlyArray<string>;
type Stored = string | number | boolean;
type Values = ReadonlyArray<readonly [string, Stored]>;
type Patch = { readonly before: string; readonly values: Values };
type Position = { readonly name: string; readonly patch?: Patch } | { readonly block: Values };
type Note = readonly [number, string, string, string, string, string?];
const START = B5_FIRST_DATA_ROW - 1;
const TYPES = TYPE_COLUMNS.map(([, column]) => column);

/** ADR 0008. Nur Abweichungen und Herkunft aufbewahren. Keine Excel-Formeln oder frei wählbaren Fachspalten. */
export type B5Reference = {
  readonly states: ReadonlyArray<readonly [number, string]>;
  readonly equipment: ReadonlyArray<readonly [string, string]>;
  readonly blocks: string;
  readonly header: ReadonlyArray<readonly [number, Patch]>;
  readonly order: ReadonlyArray<Position>;
  readonly notes: ReadonlyArray<Note>;
  /** Ab ADR 0008, bei älteren Referenzen nicht rekonstruierbar. B–BG ohne Makros oder Formeln. */
  readonly sourceRows?: ReadonlyArray<{
    readonly line: number;
    readonly cells: ReadonlyArray<Stored | null | { readonly date: string }>;
  }>;
};

function cell(row: Raw, key: string) {
  return row[columnIndex(key)] ?? "";
}
function entries(row: Raw, columns: ReadonlyArray<string>, live?: B5Row): Values {
  const result: Array<[string, Stored]> = [];
  for (const column of columns) {
    const raw = cell(row, column);
    const value = live?.[columnIndex(column)];
    if (raw === "" || raw === String(value ?? "")) {
      continue;
    }
    if (column === "I" || column === "AU") {
      if (/^\d{4}-\d\d-\d\dT/.test(raw) && Number.isFinite(Date.parse(raw))) {
        result.push([column, raw]);
      } else if (typeof value === "string") {
        result.push([column, raw]);
      }
    } else if (TYPES.includes(column) || column === "AO" || column === "T" || column === "Q") {
      if (/^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) {
        result.push([column, Number(raw)]);
      } else if (raw === "-" || column === "Q") {
        result.push([column, raw]);
      }
    } else if (column === "M" && (raw === "true" || raw === "false")) {
      result.push([column, raw === "true"]);
    } else if (column === "M" && typeof value === "boolean") {
      continue;
    } else if (column === "C" || column === "S") {
      if (raw.trim() === String(value ?? "").trim()) {
        result.push([column, raw]);
      }
    } else {
      result.push([column, raw]);
    }
  }
  return result;
}

function patch(source: Raw, live: B5Row, columns: ReadonlyArray<string>): Patch | undefined {
  const values = entries(source, columns, live);
  return values.length ? { before: JSON.stringify(live), values } : undefined;
}
function named(rows: ReadonlyArray<B5Row>) {
  const map = new Map<string, B5Row>();
  for (const row of rows.slice(START)) {
    if (typeof row[1] === "string" && row[1]) {
      map.set(row[1], row);
    }
  }
  return map;
}
function note(line: number, reason: string, raw: Raw): Note {
  return [line, reason, cell(raw, "B"), cell(raw, "AU"), cell(raw, "AV")];
}

export function captureB5Reference(
  source: ReadonlyArray<Raw>,
  live: ReadonlyArray<B5Row>,
  targets: ReadonlyMap<number, string>,
  states: ReadonlyArray<{ readonly reference: number; readonly text: string }> = [],
  equipment: ReadonlyArray<Raw> = [],
  sourceRow?: (line: number) => B5Row,
): B5Reference {
  const header: Array<[number, Patch]> = [];
  const order: Array<Position> = [];
  const notes: Array<Note> = [];
  const columns = new Map<number, Array<string>>([
    [1, ["H", "I"]],
    [3, ["D"]],
    [12, ["AU", "AV"]],
    [13, ["AU", "AV"]],
    [14, TYPES],
    [17, ["R"]],
  ]);
  const master = hasB5MasterHeader(source);
  for (let i = 0; i < START; i++) {
    const data = master && i === 16 ? b5PlantBlock(source[17] ?? []) : source[i],
      row = live[i];
    if (!data || !row) {
      continue;
    }
    const values = [
      ...entries(data, [...(columns.get(i + 1) ?? []), ...(i < 11 ? ["AU", "AV"] : [])], row),
    ];
    // FA-209: Auch ein leeres C4 oder ein von der SPS abweichendes C7 gehört zur Herkunft.
    if ([4, 6, 7].includes(i + 1) && cell(data, "C") !== String(row[columnIndex("C")] ?? "")) {
      values.push(["C", cell(data, "C")]);
    }
    if (values.length) {
      header.push([i, { before: JSON.stringify(row), values }]);
    }
  }
  const rows = named(live);
  const seen = new Map<string, number>();
  const duplicates = new Set<string>();
  const references = new Set<number>();
  const apparatus = new Set<string>();
  for (const [index, data] of source.entries()) {
    if (index < START) {
      continue;
    }
    const line = index + 1;
    const headerRow = b5PlantBlock(data);
    if (headerRow) {
      order.push({ block: entries(headerRow, ["N", "Q", "R", "AU", "AV"]) });
      continue;
    }
    const sourceName = cell(data, "B").trim();
    if (!sourceName) {
      if (
        data.some((value, index) => index > 0 && index <= B5_LAST_COLUMN && value.trim() !== "")
      ) {
        notes.push(note(line, "Ohne Namen", data));
      }
      continue;
    }
    if (/^Optional(?:\b|$)/.test(cell(data, "C"))) {
      continue;
    }
    const name = targets.get(line) ?? sourceName;
    const row = rows.get(name);
    if (!row || seen.has(name)) {
      const first = seen.get(name);
      if (first !== undefined && !duplicates.has(name)) {
        notes.push(note(first, "Doppelter Name", source[first - 1] ?? []));
        duplicates.add(name);
      }
      notes.push(note(line, row ? "Doppelter Name" : "Ohne Zuordnung", data));
      continue;
    }
    if (sourceName !== name) {
      notes.push([
        line,
        "Abweichender Quellname",
        sourceName,
        cell(data, "AU"),
        cell(data, "AV"),
        name,
      ]);
    }
    seen.set(name, line);
    references.add(Number(cell(data, "AO")));
    apparatus.add(cell(data, "O").trim());
    const changes = patch(
      data,
      row,
      row[columnIndex("AL")] || /_[A-Z]{2}\d{2,3}$/.test(name)
        ? ["C", "S", "T", "M", "AO", ...TYPES]
        : ["L", "M"],
    );
    order.push(changes ? { name, patch: changes } : { name });
  }
  return {
    header,
    order,
    notes,
    sourceRows:
      sourceRow === undefined
        ? []
        : [...new Set(notes.map(([line]) => line))]
            .toSorted((a, b) => a - b)
            .map((line) => ({
              line,
              cells: sourceRow(line)
                .slice(1, B5_LAST_COLUMN + 1)
                .map((value) =>
                  typeof value === "object" && value !== null
                    ? { date: value.toISOString() }
                    : value,
                ),
            })),
    blocks: plantBlocks(live),
    states: states.flatMap((s) =>
      references.has(s.reference) ? [[s.reference, s.text] as const] : [],
    ),
    equipment: equipment.flatMap((row) => {
      const code = cell(row, "E").trim(),
        label = cell(row, "F").trim();
      return code && label && apparatus.has(code) ? [[code, label] as const] : [];
    }),
  };
}

function plantBlocks(rows: ReadonlyArray<B5Row>) {
  return JSON.stringify(
    rows
      .slice(14)
      .flatMap((row) =>
        B5_BLOCK_LABELS.has(String(row[columnIndex("N")])) ? [row.slice(13, 18)] : [],
      ),
  );
}

function restore(row: B5Row, values: Values): B5Row {
  const copy = [...row];
  for (const [column, value] of values) {
    copy[columnIndex(column)] =
      (column === "I" || column === "AU") &&
      typeof value === "string" &&
      Number.isFinite(Date.parse(value))
        ? new Date(value)
        : value;
  }
  return copy;
}

/** Neue und gelöschte Zeilen behalten die aktuelle Gruppierung. Eine Quellzeile ersetzt nie einen Object Name. */
export function referenceRows(live: ReadonlyArray<B5Row>, ref: B5Reference): ReadonlyArray<B5Row> {
  const rows = named(live);
  const changed = new Map<string, B5Row>();
  let complete = true;
  let unchanged = true;
  let count = 0;
  for (const entry of ref.order) {
    if (!("name" in entry)) {
      continue;
    }
    count++;
    const row = rows.get(entry.name);
    if (!row) {
      complete = false;
      continue;
    }
    if (entry.patch) {
      if (entry.patch.before === JSON.stringify(row)) {
        changed.set(entry.name, restore(row, entry.patch.values));
      } else {
        unchanged = false;
      }
    }
  }
  const sameOrder = complete && count === rows.size && ref.blocks === plantBlocks(live);
  const output = live.map((row) => changed.get(String(row[1])) ?? row);
  for (const [i, change] of ref.header) {
    const row = live[i];
    if (row && (i !== 13 || (sameOrder && unchanged)) && JSON.stringify(row) === change.before) {
      output[i] = restore(row, change.values);
    }
  }
  if (!sameOrder) {
    return output;
  }
  const result = output.slice(0, START);
  for (const entry of ref.order) {
    if ("block" in entry) {
      const empty: Array<B5Cell> = Array.from({ length: live[0]?.length ?? 0 }, () => null);
      result.push(restore(empty, entry.block));
    } else {
      const row = changed.get(entry.name) ?? rows.get(entry.name);
      if (row) {
        result.push(row);
      }
    }
  }
  return result;
}

/** ADR 0008. Nur der Referenzauftrag liefert die Herkunft mit. */
export function b5WorkbookSheets(
  sheets: ReadonlyArray<B5Controller>,
  catalog: CatalogContent | undefined,
  references?: ReadonlyMap<string, B5Reference>,
) {
  const historical = references !== undefined;
  const notes: Array<B5Row> = [
    ["B5-Referenzausgabe"],
    ["Historische Werte aus Excel können von der aktuellen Fachprüfung abweichen."],
    ["Geänderte Zeilen verwenden den Arbeitsstand. Quellnamen dienen nur als Herkunft."],
    [
      "GA-Gerät",
      "Excel-Zeile",
      "Herkunft",
      "Quellname",
      "Zeitpunkt (UTC)",
      "Index",
      "Name im Importstand",
    ],
  ];
  const originals: Array<B5Row> = [];
  const aliases = new Map<number, string>();
  const names = new Map<string, Set<string>>();
  const controllerSheets = sheets.map((sheet) => {
    const reference = references?.get(sheet.gaDevice);
    const live = b5ControllerRows(sheet);
    if (reference) {
      notes.push([sheet.gaDevice, null, "Excel-Referenz"]);
      for (const [number, text] of reference.states) {
        aliases.set(number, text);
      }
      for (const [code, label] of reference.equipment) {
        const labels = names.get(code) ?? new Set<string>();
        labels.add(label);
        names.set(code, labels);
      }
      for (const entry of reference.sourceRows ?? []) {
        const cells = entry.cells.map((value) =>
          typeof value === "object" && value !== null ? new Date(value.date) : value,
        );
        originals.push([sheet.gaDevice + " / " + entry.line, ...cells]);
      }
      for (const note of reference.notes) {
        notes.push([sheet.gaDevice, ...note.map((value) => value ?? null)]);
      }
    } else if (historical) {
      notes.push([sheet.gaDevice, null, "Nur Arbeitsstand"]);
    }
    return {
      name: b5SheetName(sheet.gaDevice),
      rows: reference ? referenceRows(live, reference) : live,
      controller: true,
    };
  });
  if (historical) {
    for (const [code, labels] of names) {
      if (labels.size > 1) {
        notes.push([null, null, "Mehrere B4-Bezeichnungen", code, [...labels].join(" / ")]);
      }
    }
    if (originals.length > 0) {
      const headings = controllerSheets[0]?.rows[11]?.slice(1, B5_LAST_COLUMN + 1) ?? [];
      controllerSheets.unshift({
        name: "Quellzeilen",
        rows: [["GA / Excel-Zeile", ...headings], ...originals],
        controller: false,
      });
    }
    controllerSheets.unshift({ name: "Referenzausgabe", rows: notes, controller: false });
  }
  const supplements = (catalog === undefined ? [] : catalogSheets(catalog)).map((sheet) => {
    const rows = [...sheet.rows];
    if (historical && sheet.name === CATALOG_SHEET_NAMES.stateTexts) {
      // Nur tatsächlich verwendete, fehlende Nummern ergänzen. Bestehende B2-Zuordnungen nie umdeuten.
      const used = new Set(
        controllerSheets.flatMap((s) =>
          s.controller ? s.rows.map((row) => row[columnIndex("AO")]) : [],
        ),
      );
      for (const row of rows) {
        aliases.delete(Number(row[0]));
      }
      for (const [number, text] of aliases) {
        if (used.has(number)) {
          rows.push([number, text]);
        }
      }
    }
    if (historical && sheet.name === CATALOG_SHEET_NAMES.designations) {
      for (const [index, row] of rows.entries()) {
        const labels = names.get(String(row[4]));
        if (labels?.size === 1) {
          rows[index] = [...row.slice(0, 5), ...labels];
        }
      }
    }
    return { name: sheet.name, rows, controller: false };
  });
  return [...controllerSheets, ...supplements];
}
