import { z } from "zod";
import { sheet, pagedSheet } from "../http/sheet-page.ts";
export const handoverMeta = z.object({
  id: z.uuid(),
  name: z.string(),
  version: z.int(),
  revisionNumber: z.int().nullable(),
  savedAt: z.string(),
});
export const archiveSchema = handoverMeta.extend({
  projectId: z.uuid().nullable(),
  projectName: z.string(),
  controllerName: z.string(),
  sheets: z.array(sheet),
});
export const handoverView = z.object({
  project: z.object({ id: z.uuid(), name: z.string(), controllerName: z.string() }).nullable(),
  version: z.int(),
  canSave: z.boolean(),
  fingerprint: z.string(),
  sheets: z.array(pagedSheet),
  history: z.array(
    handoverMeta.extend({
      by: z.string(),
      projectId: z.uuid().nullable(),
      projectName: z.string(),
      controllerName: z.string(),
    }),
  ),
});
export const saveHandover = z.strictObject({
  projectId: z.uuid(),
  version: z.int().min(0),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\r\n]+$/),
});
export type SaveHandover = z.infer<typeof saveHandover>;
