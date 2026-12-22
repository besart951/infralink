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
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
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

const differenceSchema = z.object({
  key: z.string(),
  field: z.string(),
  file: z.string(),
  infralink: z.string(),
  selectable: z.boolean(),
});

const side = z.enum(["file", "infralink"]);

/** Wahl im Abgleich (ADR 0007): Grundwahl, Einzelwahlen pro Schlüssel, Versionen aus der Vorschau. */
export const b5ChoicesSchema = z.object({
  default: side,
  fields: z.record(z.string().max(200), side),
  confirmedRooms: z
    .record(z.string().regex(/^\d{4} [RZ]\d{2}$/), z.string().min(1).max(40))
    .optional(),
  versions: z.object({
    devices: z.record(z.string().max(200), z.int().nonnegative()),
    controllers: z.record(z.string().max(10), z.int().nonnegative()),
  }),
});

/** Prüfbericht des B5-Imports mit Abgleich (Pflichtenheft 6.2, ADR 0007). */
export const b5ImportReportSchema = z.object({
  b4: z.object({ unknownRows: z.int(), unknownDevices: z.int(), missingPlant: z.int() }),
  checksum: z.string(),
  catalogVersion: z.object({ id: z.uuid(), label: z.string() }),
  cabinet: z.string(),
  roomProposals: z.array(
    z.object({
      key: z.string(),
      number: z.string().nullable(),
      devices: z.int(),
      texts: z.array(z.string()),
    }),
  ),
  structure: z.array(
    z.object({
      kind: z.enum([
        "building-group",
        "iws-code",
        "cabinet",
        "plant",
        "controller",
        "mstp",
        "room",
      ]),
      label: z.string(),
      exists: z.boolean(),
    }),
  ),
  controllers: z.array(
    z.object({
      gaDevice: z.string(),
      exists: z.boolean(),
      version: z.int().nullable(),
      differences: z.array(differenceSchema),
    }),
  ),
  devices: z.array(
    z.object({
      name: z.string(),
      gaDevice: z.string(),
      status: z.enum(["new", "same", "different", "only-infralink"]),
      template: z.string(),
      version: z.int().nullable(),
      lockedBy: z.string().nullable(),
      note: z.string().nullable(),
      differences: z.array(differenceSchema),
    }),
  ),
  variants: z.array(
    z.object({
      label: z.string(),
      pattern: z.string(),
      exists: z.boolean(),
      newApparatus: z.boolean(),
      deviceCount: z.int(),
      objectCount: z.int(),
    }),
  ),
  issues: z.array(
    z.object({
      sheet: z.string(),
      row: z.int(),
      severity: z.enum(["error", "warning"]),
      message: z.string(),
    }),
  ),
  blockers: z.array(z.string()),
  objectCount: z.int(),
  applied: z
    .object({
      devices: z.int(),
      objects: z.int(),
      variants: z.int(),
      structure: z.int(),
      updated: z.int(),
      skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
    })
    .nullable(),
});
export type B5ImportReportDto = z.infer<typeof b5ImportReportSchema>;
