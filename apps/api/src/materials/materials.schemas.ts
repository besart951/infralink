import { pagedSheet } from "../http/sheet-page.ts";
import { z } from "zod";
import { MAX_QUANTITY, MATERIAL_SOURCES, MATERIAL_STAGES } from "@infralink/domain";
const id = z.uuid();
const quantity = z.int().min(1).max(MAX_QUANTITY);
const clean = z
  .string()
  .trim()
  .max(500)
  .regex(/^[^\p{Cc}]*$/u);
const label = clean.max(150).min(1);
const definition = z.strictObject({
  manufacturer: label,
  model: label,
  number: label,
  unit: label.max(30),
  datasheet: clean.max(500),
  supplier: clean.max(150),
  priceReference: clean.max(150),
  accessories: z.array(z.strictObject({ articleId: id, quantity })).max(40),
  alternatives: z.array(id).max(40),
});
export const articleSchema = z.object({
  id,
  familyId: id,
  version: z.int(),
  definition,
  approvedAt: z.string(),
  approvedBy: z.string().nullable(),
});
export const publishArticle = z.strictObject({
  definition,
  previousId: id.nullable(),
  confirmed: z.literal(true),
});
export type PublishArticle = z.infer<typeof publishArticle>;
const source = z.strictObject({
  kind: z.enum(MATERIAL_SOURCES),
  id: z.string().min(1).max(300),
  label: z.string().max(2048),
  version: z.int().positive(),
  controllerId: id.nullable(),
});
const lines = z
  .array(
    z.strictObject({
      id,
      articleId: id,
      choiceId: id.nullable(),
      quantity,
      source: source.nullable(),
      stage: z.enum(MATERIAL_STAGES),
      accessories: z.array(id).max(40),
      note: clean.max(500),
    }),
  )
  .max(20_000);
export const saveMaterial = z.strictObject({
  name: label.max(120),
  version: z.int().nonnegative(),
  lines,
});
export type SaveMaterial = z.infer<typeof saveMaterial>;
const total = z.object({
  article: articleSchema.omit({ approvedBy: true, approvedAt: true }),
  estimated: z.int(),
  confirmed: z.int(),
  manual: z.int(),
});
export const materialReport = z.object({
  ...saveMaterial.shape,
  id,
  projectId: id,
  projectName: z.string(),
  savedAt: z.string(),
  totals: z.array(total),
});
export const materialTable = z.object({
  report: z.object({ id, name: label, version: z.int() }),
  before: z.int().nullable(),
  sheets: z.array(pagedSheet),
});
export const materialsView = z.object({
  next: z.int().nullable(),
  snapshot: z.string(),
  stale: z.int(),
  project: z.object({ id, name: z.string() }),
  canEdit: z.boolean(),
  canPublish: z.boolean(),
  sources: z.array(source),
  articles: z.array(articleSchema),
  report: materialReport.nullable(),
  history: z.array(
    z.object({ version: z.int(), name: z.string(), at: z.string(), by: z.string() }),
  ),
});
