import { z } from "zod";
import type { HandoverSheet } from "@infralink/domain";
export const sheet = z.object({
  name: z.string(),
  columns: z.array(z.string()),
  rows: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      values: z.array(z.union([z.number(), z.string()]).nullable()),
    }),
  ),
});

export const pagedSheet = sheet.extend({ count: z.int(), matches: z.int(), offset: z.int() });
export type SheetSelection = { file: boolean; tab: string; offset: number; q: string };
export function sheetPage(sheet: HandoverSheet, selection: SheetSelection) {
  const { file, tab, offset, q } = selection;
  const count = sheet.rows.length;
  if (file) {
    return { ...sheet, offset: 0, matches: count, count };
  }
  if (sheet.name !== tab) {
    return { ...sheet, rows: [], offset: 0, matches: count, count };
  }
  const term = q.trim().toLocaleLowerCase("de-CH");
  const matches = term
    ? sheet.rows.filter((r) =>
        r.values.some((v) =>
          String(v ?? "Offen")
            .toLocaleLowerCase("de-CH")
            .includes(term),
        ),
      )
    : sheet.rows;
  const start = Math.min(offset, Math.max(0, (Math.ceil(matches.length / 40) - 1) * 40));
  return {
    ...sheet,
    count,
    matches: matches.length,
    offset: start,
    rows: matches.slice(start, start + 40),
  };
}
