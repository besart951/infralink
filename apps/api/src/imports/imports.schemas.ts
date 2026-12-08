import { z } from "zod";

const entry = z.object({
  action: z.enum(["create", "update", "unchanged", "conflict"]),
  number: z.string(),
  name: z.string(),
  changes: z.array(z.string()),
  issue: z.string().nullable(),
  row: z.int(),
});

/** Prüfbericht des Imports: neu, geändert, markiert, fehlend, fehlerhaft (Pflichtenheft 6). */
export const importReportSchema = z.object({
  applied: z.boolean(),
  summary: z.object({
    buildingGroups: z.int(),
    iwsCodes: z.int(),
    cabinets: z.object({ create: z.int(), update: z.int(), unchanged: z.int() }),
    plants: z.object({ create: z.int(), update: z.int(), unchanged: z.int(), conflict: z.int() }),
    marked: z.int(),
    missing: z.int(),
    errors: z.int(),
  }),
  newBuildingGroups: z.array(z.int()),
  newIwsCodes: z.array(z.string()),
  cabinets: z.array(entry),
  plants: z.array(entry),
  missing: z.array(z.object({ kind: z.enum(["cabinet", "plant"]), label: z.string() })),
  errors: z.array(z.object({ row: z.int(), message: z.string() })),
});
export type ImportReportDto = z.infer<typeof importReportSchema>;
