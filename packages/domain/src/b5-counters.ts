import type { B5Row } from "./b5.ts";
import {
  b5ObjectSuffix,
  B5_FIRST_DATA_ROW,
  b5HwCount,
  columnIndex,
  HW_COLUMNS,
  TYPE_COLUMNS,
} from "./b5.ts";
import { countController } from "./counters.ts";
import type { BacnetObjectType, HwPoint } from "./values.ts";
import { addressWidth, BACNET_OBJECT_TYPES, isOneOf } from "./values.ts";

type CounterFinding = {
  readonly row: number;
  readonly column: string;
  readonly kind: "address" | "marking" | "hardware" | "type-total" | "hardware-total";
  readonly message: string;
};

function value(row: B5Row, column: string): string {
  return String(row[columnIndex(column)] ?? "").trim();
}

/** FA-553, PR-20: Namensendung, AL, Typmarkierung und Zeile 14 unabhängig vergleichen. */
export function auditB5Counters(rows: ReadonlyArray<B5Row>, separator = "_") {
  const findings: Array<CounterFinding> = [];
  const objects: Array<{ type: BacnetObjectType; hwPoints: Partial<Record<HwPoint, number>> }> = [];
  for (const [index, row] of rows.entries()) {
    const line = index + 1;
    if (line < B5_FIRST_DATA_ROW) {
      continue;
    }
    const suffix = b5ObjectSuffix(value(row, "B"), separator);
    const type = suffix?.type;
    const address = value(row, "AL");
    if (
      !type ||
      !isOneOf(BACNET_OBJECT_TYPES, type) ||
      suffix?.digits?.length !== addressWidth(type)
    ) {
      if (address && address !== "-") {
        findings.push({
          row: line,
          column: "AL",
          kind: "address",
          message: `AL ${address} ohne gültige Objektendung (FA-553)`,
        });
      }
      continue;
    }
    const expected = type + suffix.digits;
    if (address !== expected) {
      findings.push({
        row: line,
        column: "AL",
        kind: "address",
        message: `AL ${address || "(leer)"} weicht von ${expected} im Namen ab (FA-553)`,
      });
    }
    for (const [candidate, column] of TYPE_COLUMNS) {
      const marker = value(row, column);
      if (candidate === type ? marker !== "1" : marker !== "-" && marker !== "") {
        findings.push({
          row: line,
          column,
          kind: "marking",
          message: `${column} (${candidate}): Markierung ${marker || "(leer)"} passt nicht zu ${expected} (FA-553)`,
        });
      }
    }
    const hwPoints: Partial<Record<HwPoint, number>> = {};
    for (const [point, column] of HW_COLUMNS) {
      const raw = value(row, column);
      if (raw === "" || raw === "-") {
        continue;
      }
      const amount = b5HwCount(raw);
      if (amount !== undefined) {
        hwPoints[point] = amount;
      } else {
        findings.push({
          row: line,
          column,
          kind: "hardware",
          message: `${column}: ganze Anzahl für ${point} von 0 bis 32767 erforderlich (PR-20)`,
        });
      }
    }
    objects.push({ type, hwPoints });
  }
  const totals = countController(objects);
  const header = rows[13] ?? [];
  const check = (
    column: string,
    label: string,
    expected: number,
    kind: "type-total" | "hardware-total",
  ) => {
    const raw = value(header, column);
    if (!raw || Number(raw) !== expected) {
      findings.push({
        row: 14,
        column,
        kind,
        message: `${column}14 (${label}): ${raw || "(leer)"}, aus allen Objektzeilen berechnet ${expected} (FA-553)`,
      });
    }
  };
  for (const [type, column] of TYPE_COLUMNS) {
    check(column, type, totals.types[type], "type-total");
  }
  for (const [point, column] of HW_COLUMNS) {
    check(column, point, totals.hw[point], "hardware-total");
  }
  return { totals, findings };
}
