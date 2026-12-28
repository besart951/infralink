import {
  BACNET_OBJECT_TYPES,
  COMPARISON_MODES,
  GMS_DIFFERENCES,
  GMS_PAGE_SIZE,
  isEvidenceReference,
} from "@infralink/domain";
import { z } from "zod";
import { extractSchema } from "./instances.schemas.ts";

const checksum = z.string().regex(/^[0-9a-f]{64}$/);
const reference = z.string().trim().refine(isEvidenceReference);
const entry = extractSchema.shape.objects.element.required();
/** Die Ist-Datei darf leer sein, etwa nach einem vollständig fehlgeschlagenen Import. */
export const gmsExtract = extractSchema.extend({ objects: z.array(entry).max(100_000) });

const decision = z.strictObject({
  fingerprint: checksum,
  confirm: z.literal(true),
  reference,
});
export const comparisonDecision = z.discriminatedUnion("mode", [
  decision.extend({ mode: z.literal("local") }),
  decision.extend({ mode: z.literal("integrator"), protocol: z.literal(true) }),
]);
export type ComparisonDecision = z.infer<typeof comparisonDecision>;
const summary = z.object({
  ok: z.boolean(),
  expected: z.int().positive(),
  actual: z.int().nonnegative(),
  missing: z.int().nonnegative(),
  extra: z.int().nonnegative(),
  names: z.int().nonnegative(),
  stateTexts: z.int().nonnegative(),
  units: z.int().nonnegative(),
});
const item = z.union([z.string(), z.int(), z.array(z.string())]).nullable();
const change = z.object({ field: z.enum(GMS_DIFFERENCES), expected: item, actual: item });
const difference = z.object({
  objectName: z.string(),
  type: z.enum(BACNET_OBJECT_TYPES),
  instanceNumber: z.int(),
  expectedPosition: z.int().nullable(),
  actualPosition: z.int().nullable(),
  changes: z.array(change),
});
const base = z.object({ checksum, extractChecksum: checksum, summary });
export const gmsPreview = base.extend({
  fingerprint: checksum,
  total: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  differences: z.array(difference).max(GMS_PAGE_SIZE),
});
export const gmsReceipt = base.extend({
  mode: z.enum(COMPARISON_MODES),
  reference: z.string(),
  version: z.int().positive(),
  author: z.string(),
  createdAt: z.iso.datetime(),
});
export const gmsHistory = z.array(gmsReceipt);
const file = { type: "string", format: "binary" } as const;
export const reviewFields = z.strictObject({}).meta({ properties: { file }, required: ["file"] });
export const submitFields = z.strictObject({ decision: z.string() }).meta({
  properties: {
    file,
    decision: {
      type: "string",
      description:
        "JSON mit fingerprint, mode, reference, confirm und bei externen Nachweisen protocol",
    },
  },
  required: ["file", "decision"],
});
