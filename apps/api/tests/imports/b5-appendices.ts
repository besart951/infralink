import {
  B5_FIRST_DATA_ROW,
  canonicalSystemPart,
  CATALOG_SHEET_NAMES,
  columnIndex,
} from "@infralink/domain";

export type Cell = string | number | boolean | Date | null;
export type Row = ReadonlyArray<Cell>;
export type Sheet = { readonly sheet: string; readonly data: ReadonlyArray<Row> };

type Lookup = Map<string, Set<string>>;

function record(index: Lookup, key: string, value: string) {
  if (!key) {
    return;
  }
  const values = index.get(key) ?? new Set<string>();
  values.add(value);
  index.set(key, values);
}

function part(code: string) {
  return canonicalSystemPart(code.replace(/^([RZ])NN$/, "$101"));
}

/** T-03: Im Original stehen B4-Kürzel in zwei unabhängigen Listen. Im Export wiederholen
 * sich die Bezeichnungen pro Kombination. Nur identische Wiederholungen zusammenfassen. */
function catalog(sheets: ReadonlyArray<Sheet>, layout: "original" | "export") {
  const compact = layout === "export";
  const classes: Lookup = new Map();
  const parts: Lookup = new Map();
  const equipment: Lookup = new Map();
  const rows = (name: string) => sheets.find((entry) => entry.sheet === name)?.data ?? [];
  let category = "";
  for (const row of rows(CATALOG_SHEET_NAMES.notificationClasses)) {
    const number = String(row[compact ? 0 : 2] ?? "").trim();
    const label = String(row[compact ? 2 : 1] ?? "").trim();
    if (compact || label) {
      category = label.replaceAll(/-\s*\n\s*/g, "").replaceAll(/\s*\n\s*/g, " ");
    }
    if (!/^\d+$/.test(number)) {
      continue;
    }
    const name = String(row[compact ? 1 : 4] ?? "")
      .split("\n")[0]
      ?.trim();
    record(classes, String(Number(number)), name ? JSON.stringify([name, category]) : "");
  }
  for (const row of rows(CATALOG_SHEET_NAMES.designations)) {
    const offset = compact ? 2 : 1;
    record(parts, part(String(row[offset] ?? "").trim()), String(row[offset + 1] ?? "").trim());
    record(equipment, String(row[4] ?? "").trim(), String(row[5] ?? "").trim());
  }
  return { classes, parts, equipment };
}

function compareUsed(keys: Set<string>, original: Lookup, exported: Lookup) {
  const differences = [];
  for (const key of keys) {
    const before = [...(original.get(key) ?? [])];
    const after = [...(exported.get(key) ?? [])];
    if (!before[0] || before.length !== 1 || after.length !== 1 || before[0] !== after[0]) {
      differences.push({ key, before, after });
    }
  }
  return { used: keys.size, differences };
}

export function auditAppendices(original: ReadonlyArray<Sheet>, exported: ReadonlyArray<Sheet>) {
  const classes = new Set<string>();
  const parts = new Set<string>();
  const equipment = new Set<string>();
  for (const { sheet, data } of [...original, ...exported]) {
    if (!sheet.startsWith("Projekt Controller ")) {
      continue;
    }
    for (const row of data.slice(B5_FIRST_DATA_ROW - 1)) {
      if (!String(row[1] ?? "").includes("_")) {
        continue;
      }
      const read = (column: string) => String(row[columnIndex(column)] ?? "").trim();
      const address = /_NC([0-9]{3})$/.exec(read("B"))?.[1];
      if (address) {
        classes.add(String(Number(address)));
      }
      const number = read("E");
      if (number && number !== "-") {
        classes.add(/^\d+$/.test(number) ? String(Number(number)) : number);
      }
      if (read("N")) {
        parts.add(part(read("N")));
      }
      if (read("O")) {
        equipment.add(read("O"));
      }
    }
  }
  const source = catalog(original, "original");
  const target = catalog(exported, "export");
  return {
    notificationClasses: compareUsed(classes, source.classes, target.classes),
    systemParts: compareUsed(parts, source.parts, target.parts),
    apparatus: compareUsed(equipment, source.equipment, target.equipment),
  };
}
