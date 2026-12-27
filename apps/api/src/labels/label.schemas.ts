import { labelIssues, LABEL_FIELDS, LABEL_SCOPES } from "@infralink/domain";
import { z } from "zod";
const clean = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^\p{Cc}]+$/u);
const part = z.strictObject({
  field: z.enum(LABEL_FIELDS),
  before: z
    .string()
    .max(16)
    .regex(/^[^\p{Cc}]*$/u),
  digits: z.int().min(0).max(12),
  literal: z
    .string()
    .max(120)
    .regex(/^[^\p{Cc}]*$/u),
  required: z.boolean(),
});
const definition = z
  .strictObject({
    name: clean(80),
    purpose: clean(120),
    scope: z.enum(LABEL_SCOPES),
    source: z.strictObject({ title: clean(200), revision: clean(80), location: clean(200) }),
    parts: z.array(part).min(1).max(24),
  })
  .refine(
    (profile) => Object.keys(labelIssues(profile)).length === 0,
    "Bitte die Bestandteile der Beschriftung prüfen.",
  );
export const publishLabel = z.strictObject({
  previousId: z.uuid().optional(),
  projectId: z.uuid().nullable(),
  definition,
  confirmed: z.literal(true),
  preview: z.strictObject({
    deviceId: z.uuid(),
    version: z.int().positive(),
    text: z.string().min(1).max(16_000),
  }),
});
export type PublishLabel = z.infer<typeof publishLabel>;
export const publishedLabel = z.object({
  id: z.uuid(),
  familyId: z.uuid(),
  version: z.int(),
  approvedAt: z.string(),
  approvedBy: z.string().nullable(),
  definition,
});
export const labelList = z.object({
  profiles: z.array(publishedLabel),
  projectId: z.uuid().nullable(),
  projectName: z.string().nullable(),
});
