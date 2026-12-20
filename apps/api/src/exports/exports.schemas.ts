import { z } from "zod";
import { EXPORT_KINDS, EXPORT_STATUSES } from "../db/schema/index.ts";

/** Schemas für Exportaufträge (Pflichtenheft Kapitel 6, ADR 0005). */

export const cabinetExportBody = z.strictObject({ kind: z.enum(["b5-xlsx", "b5-reference"]) });
export type CabinetExportBody = z.infer<typeof cabinetExportBody>;

export const controllerExportBody = z.strictObject({
  kind: z.enum(["controller-csv", "controller-ede"]),
});
export type ControllerExportBody = z.infer<typeof controllerExportBody>;

export const revisionExportBody = z.strictObject({ kind: z.enum(["b5-xlsx", "controller-csv"]) });
export type RevisionExportBody = z.infer<typeof revisionExportBody>;

export const exportJobSchema = z.object({
  id: z.uuid(),
  kind: z.enum(EXPORT_KINDS),
  status: z.enum(EXPORT_STATUSES),
  progress: z.int().min(0).max(100),
  fileName: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
});

export const exportJobListSchema = z.array(exportJobSchema);
