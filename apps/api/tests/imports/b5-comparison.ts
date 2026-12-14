import {
  BACNET_OBJECT_TYPES,
  CATALOG_SHEET_NAMES,
  addressWidth,
  isOneOf,
  B5_FIRST_DATA_ROW,
  B5_LAST_COLUMN,
  columnIndex,
  withoutLeadingZeros,
} from "@infralink/domain";
import readXlsxFile from "read-excel-file/node";

type Cell = string | number | boolean | Date | null;
type Row = ReadonlyArray<Cell>;
type Sheet = { readonly sheet: string; readonly data: ReadonlyArray<Row> };
const kinds = ["duplicate", "missing", "added", "value", "sheet"] as const;
const sections = ["header", "plant", "name", "unnamed"] as const;
type Section = (typeof sections)[number];
type Entry = { line: number; cells: Row; section: Section };

type Difference = {
  sheet: string;
  key: string;
  kind: (typeof kinds)[number];
  edgeWhitespace?: true;
  originalLine: number | null;
  exportedLine: number | null;
  column: string;
  original: Cell;
  exported: Cell;
};

function letters(index: number): string {
  const prefix = index < 26 ? "" : String.fromCharCode(64 + Math.floor(index / 26));
  return prefix + String.fromCharCode(65 + (index % 26));
}

function comparable(value: Cell, line: number, column: number) {
  if (value !== null && typeof value === "object") {
    // Excel serialisiert auch ganze Sekunden als Tagesbruchteile mit Rundungsfehlern.
    const ms = value.getTime();
    return new Date(ms % 1000 === 999 ? ms + 1 : ms).toISOString();
  }
  if (column === 2 && line >= 8 && line <= 10 && typeof value === "string") {
    return withoutLeadingZeros(value);
  }
  return value;
}

function isObjectName(name: string) {
  const suffix = /_([A-Z]{2})([0-9]{2,3})$/.exec(name);
  const type = suffix?.[1];
  return (
    type !== undefined &&
    isOneOf(BACNET_OBJECT_TYPES, type) &&
    suffix?.[2]?.length === addressWidth(type)
  );
}

function indexRows(rows: ReadonlyArray<Row>) {
  const entries = new Map<string, Array<Entry>>();
  let objects = 0;
  for (const [index, cells] of rows.entries()) {
    const line = index + 1;
    if (cells.slice(1, B5_LAST_COLUMN + 1).every((value) => value === null || value === "")) {
      continue;
    }
    const name = String(cells[1] ?? "");
    let section: Section = "header";
    let identity = String(line);
    if (line >= B5_FIRST_DATA_ROW) {
      const label = cells[columnIndex("N")];
      if (
        label === "IWS Code:" ||
        label === "Gebäudegruppe:" ||
        label === "Anlageart/Laufnummer:"
      ) {
        // Die drei Kopfzeilen gehören zur Anlage in Q der dritten Zeile.
        const offset = label === "IWS Code:" ? 2 : Number(label === "Gebäudegruppe:");
        section = "plant";
        identity = String(rows[index + offset]?.[columnIndex("Q")]) + ":" + label;
      } else {
        const object = isObjectName(name);
        if (!object && /^Optional(?:\b|$)/.test(String(cells[2] ?? ""))) {
          continue;
        }
        if (object) {
          objects++;
        }
        section = name ? "name" : "unnamed";
        identity = name || String(line);
      }
    }
    const key = section + ":" + identity;
    const group = entries.get(key) ?? [];
    group.push({ line, cells, section });
    entries.set(key, group);
  }
  return { entries, objects };
}

/** T-03: B2 der Masterliste (B, C–R) und der InfraLink-Beilage (A, B) unabhängig vom Import auflösen. */
function stateIndex(sheets: ReadonlyArray<Sheet>) {
  const rows = sheets.find((sheet) => sheet.sheet === CATALOG_SHEET_NAMES.stateTexts)?.data ?? [];
  const compact = rows.some((row) => row[0] === "Ref. Nummer");
  const result = new Map<number, string>();
  for (const row of rows) {
    const key = row[compact ? 0 : 1];
    if (!/^\d+$/.test(String(key))) {
      continue;
    }
    const states = compact
      ? String(row[1] ?? "")
          .split(";")
          .map((state) => state.trim())
      : row.slice(2, 18).map((state) => String(state ?? "").trim() || "-");
    while (states.at(-1) === "-") {
      states.pop();
    }
    if (states.length > 0) {
      result.set(Number(key), states.join("; "));
    }
  }
  return result;
}

function auditStates(sheets: ReadonlyArray<Sheet>, index: ReadonlyMap<number, string>) {
  let references = 0;
  const invalid: Array<{
    sheet: string;
    line: number;
    reference: Cell;
    text: string;
    resolved?: string;
  }> = [];
  for (const { sheet, data } of sheets) {
    if (!sheet.startsWith("Projekt Controller ")) {
      continue;
    }
    for (const [i, row] of data.entries()) {
      if (i + 1 < B5_FIRST_DATA_ROW || !isObjectName(String(row[1] ?? ""))) {
        continue;
      }
      const reference = row[columnIndex("AO")] ?? null;
      const text = String(row[columnIndex("D")] ?? "")
        .split(";")
        .map((state) => state.trim())
        .join("; ")
        .replace(/(?:; -)+$/, "");
      if (reference === null || reference === "-" || reference === "") {
        if (text && text !== "-") {
          invalid.push({ sheet, line: i + 1, reference, text });
        }
        continue;
      }
      references++;
      const resolved = index.get(Number(reference));
      if (resolved !== text) {
        invalid.push({ sheet, line: i + 1, reference, text, resolved });
      }
    }
  }
  return { references, invalid };
}

export function compareSheets(original: ReadonlyArray<Sheet>, exported: ReadonlyArray<Sheet>) {
  const differences: Array<Difference> = [];
  const counts: Array<{ sheet: string; original: number; exported: number }> = [];
  const names = new Set([...original, ...exported].map((item) => item.sheet));
  for (const sheet of names) {
    if (!sheet.startsWith("Projekt Controller ")) {
      continue;
    }
    const a = original.find((item) => item.sheet === sheet);
    const b = exported.find((item) => item.sheet === sheet);
    const left = indexRows(a?.data ?? []);
    const right = indexRows(b?.data ?? []);
    counts.push({ sheet, original: left.objects, exported: right.objects });
    if (!a || !b) {
      differences.push({
        sheet,
        key: sheet,
        kind: "sheet",
        originalLine: null,
        exportedLine: null,
        column: "B",
        original: a?.sheet ?? null,
        exported: b?.sheet ?? null,
      });
    }
    for (const key of new Set([...left.entries.keys(), ...right.entries.keys()])) {
      const before = left.entries.get(key) ?? [];
      const after = right.entries.get(key) ?? [];
      for (let i = 0; i < Math.max(before.length, after.length); i++) {
        const old = before[i];
        const current = after[i];
        const location = {
          sheet,
          key,
          originalLine: old?.line ?? null,
          exportedLine: current?.line ?? null,
        };
        const section = old?.section ?? current?.section;
        const identityColumn = section === "plant" ? columnIndex("Q") : 1;
        const identity = {
          ...location,
          column: letters(identityColumn),
          original: old?.cells[identityColumn] ?? null,
          exported: current?.cells[identityColumn] ?? null,
        };
        if (i > 0 && section === "name") {
          differences.push({ ...identity, kind: "duplicate" });
        }
        if (!old || !current) {
          differences.push({ ...identity, kind: old ? "missing" : "added" });
          continue;
        }
        for (let column = 1; column <= B5_LAST_COLUMN; column++) {
          const first = old.cells[column] ?? null;
          const second = current.cells[column] ?? null;
          if (comparable(first, old.line, column) !== comparable(second, current.line, column)) {
            const difference: Difference = {
              ...location,
              kind: "value",
              column: letters(column),
              original: first,
              exported: second,
            };
            if (
              typeof first === "string" &&
              typeof second === "string" &&
              first.trim() === second.trim()
            ) {
              difference.edgeWhitespace = true;
            }
            differences.push(difference);
          }
        }
      }
    }
  }
  const source = stateIndex(original);
  const target = stateIndex(exported);
  const changes = differences.flatMap((diff) => {
    if (diff.kind !== "value" || diff.column !== "AO" || !isObjectName(diff.key)) {
      return [];
    }
    const before = source.get(Number(diff.original));
    const after = target.get(Number(diff.exported));
    return [
      {
        sheet: diff.sheet,
        line: diff.originalLine,
        original: diff.original,
        exported: diff.exported,
        before,
        after,
        sameSequence: before !== undefined && before === after,
      },
    ];
  });
  const b2 = {
    original: auditStates(original, source),
    exported: auditStates(exported, target),
    changes,
  };
  return { counts, differences, b2 };
}

export async function compareWorkbooks(original: Buffer, exported: Buffer) {
  // Anders als beim produktiven Import sind auch führende und abschliessende Leerzeichen relevant.
  return compareSheets(
    await readXlsxFile(original, { trim: false }),
    await readXlsxFile(exported, { trim: false }),
  );
}
