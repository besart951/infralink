import { z } from "zod";
import {
  requiresInspectionNote,
  INSPECTION_KINDS,
  INSPECTION_OUTCOMES,
  INSPECTION_PAGE,
} from "@infralink/domain";
import { archiveSchema } from "../handovers/handovers.schemas.ts";
export const inspectionSource = archiveSchema.omit({ sheets: true });
export const inspectionSources = z.object({
  history: z.array(inspectionSource),
  canPrepare: z.boolean(),
});
const result = z.object({
  key: z.string().min(1).max(160),
  outcome: z.enum(INSPECTION_OUTCOMES),
  note: z
    .string()
    .trim()
    .max(1200)
    .regex(/^(?:[^\p{Cc}]|[\n\r\t])*$/u),
});
export const inspectionEntry = result.extend({
  author: z.string(),
  at: z.string(),
  by: z.uuid(),
  version: z.int(),
  photoId: z.uuid().nullable(),
});
export const inspectionMeta = z.object({
  version: z.int(),
  author: z.string(),
  by: z.uuid(),
  at: z.string(),
  count: z.int(),
});
export const inspectionView = z.object({
  source: inspectionSource,
  editable: z.boolean(),
  version: z.int(),
  versions: z.array(inspectionMeta),
  counts: z.object({
    open: z.number(),
    passed: z.number(),
    blocked: z.number(),
    failed: z.number(),
  }),
  total: z.number(),
  rows: z.array(
    z.object({
      key: z.string(),
      kind: z.enum(INSPECTION_KINDS),
      label: z.string(),
      detail: z.string(),
      expected: z.string().nullable(),
      quantity: z.int(),
      latest: inspectionEntry.nullable(),
    }),
  ),
  entries: z.array(inspectionEntry),
});
export const proof = z.object({ jpeg: z.string() });
export const saveInspection = z
  .strictObject({
    changes: z
      .array(
        result
          .strict()
          .extend({
            previous: z.int().min(0),
            jpeg: z.string().min(4).max(1_398_104).nullable(),
          })
          .refine((r) => !requiresInspectionNote(r.outcome) || r.note !== "", {
            message: "Negativen Befund oder Blockade begründen.",
          }),
      )
      .min(1)
      .max(INSPECTION_PAGE),
  })
  .refine((b) => new Set(b.changes.map((c) => c.key)).size === b.changes.length);
export type SaveInspection = z.infer<typeof saveInspection>;
export const inspectionFilter = z.object({
  version: z.int().min(0).optional(),
  offset: z.int().min(0).default(0),
  q: z.string().max(160).default(""),
  state: z.enum(["open", ...INSPECTION_OUTCOMES]).optional(),
  kind: z.enum(INSPECTION_KINDS).optional(),
  watch: z.string().max(5000).default(""),
  file: z.boolean().default(false),
});
export type Selection = z.infer<typeof inspectionFilter>;
