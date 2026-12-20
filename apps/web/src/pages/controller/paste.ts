import type { Result } from "@infralink/domain";
import { hasNcAddressConflict, ok, err } from "@infralink/domain";
import type { ObjectEditColumn } from "../../design-system/index.ts";
import type { ObjectRowDto } from "../../api/device-queries.ts";
import type { DraftField } from "./device-draft.ts";

export const EDIT_COLUMNS = {
  description: { field: "textFix", label: "Text fix" },
  stateText: { field: "stateText", label: "Zustandstext" },
  nc: { field: "nc", label: "Meldeklasse" },
} as const satisfies Record<ObjectEditColumn, { field: DraftField; label: string }>;

export function pasteColumns(start: ObjectEditColumn) {
  const columns = Object.values(EDIT_COLUMNS);
  return columns.slice(columns.indexOf(EDIT_COLUMNS[start]));
}

type Catalog = {
  readonly notificationClasses: ReadonlyArray<{ readonly number: number }>;
  readonly stateTexts: ReadonlyArray<{ readonly text: string }>;
};

export function pasteIssue(
  field: (typeof EDIT_COLUMNS)[ObjectEditColumn]["field"],
  value: string,
  object: Pick<ObjectRowDto, "type" | "address">,
  catalog: Catalog | undefined,
): string | undefined {
  if (/[\r\n\t]/.test(value) || value.includes(String.fromCharCode(0))) {
    return "Unzulässiges Steuerzeichen";
  }
  if (field === "textFix" && value.length > 120) {
    return "Maximal 120 Zeichen";
  }
  if (field === "stateText" && value.length > 2000) {
    return "Maximal 2000 Zeichen";
  }
  if (field === "nc" && value !== "") {
    if (!/^\d{1,3}$/.test(value) || Number(value) > 255) {
      return "Nur 0–255 oder leer";
    }
    if (hasNcAddressConflict(object, Number(value))) {
      return "Abweichung von NC-Adresse";
    }
    if (catalog && !catalog.notificationClasses.some((item) => item.number === Number(value))) {
      return "Fehlt in B3";
    }
  }
  if (
    field === "stateText" &&
    /[^\s;-]/.test(value) &&
    catalog &&
    !catalog.stateTexts.some((item) => item.text === value)
  ) {
    return "Fehlt in B2";
  }
  return undefined;
}

/** Excel liefert tabgetrennten Text, ggf. mit maskierten Anführungszeichen und Umbrüchen innerhalb einer Zelle. */
export function parseCells(text: string): Result<Array<Array<string>>, string> {
  if (text.length > 200_000) {
    return err("Bitte höchstens 200’000 Zeichen einfügen.");
  }
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  let count = 0;
  const source = text.replaceAll(/\r\n?/g, "\n");
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character !== '"') {
        cell += character;
      } else if (source[index + 1] === '"') {
        cell += '"';
        index++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (character === "\t" || character === "\n") {
      row.push(cell);
      count++;
      if (count > 500) {
        return err("Bitte höchstens 500 Zellen einfügen.");
      }
      cell = "";
      closed = false;
      if (character === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (closed) {
      return err("Unerwartetes Zeichen nach einem Anführungszeichen.");
    } else if (character === '"' && cell === "") {
      quoted = true;
    } else {
      cell += character;
    }
  }
  if (quoted) {
    return err("Schliessendes Anführungszeichen fehlt.");
  }
  if (!source.endsWith("\n")) {
    if (count >= 500) {
      return err("Bitte höchstens 500 Zellen einfügen.");
    }
    rows.push([...row, cell]);
  }
  return ok(rows);
}
