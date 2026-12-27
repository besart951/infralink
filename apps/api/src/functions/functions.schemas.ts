import { z } from "zod";
import { validFunctionBlock } from "@infralink/domain";
const id = z.uuid();
const clean = z
  .string()
  .trim()
  .max(150)
  .regex(/^[^\p{Cc}]*$/u);
const label = clean.min(1);
const prose = z
  .string()
  .trim()
  .max(8000)
  .regex(/^(?:[^\p{Cc}]|[\n\r\t])*$/u);
const field = { id, label };
const definition = z.strictObject({
  name: label,
  source: prose.min(1),
  text: prose.min(1),
  parameters: z.array(z.strictObject({ ...field, unit: clean })).max(80),
  references: z.array(z.strictObject({ ...field, point: z.boolean() })).max(80),
  checks: z
    .array(z.strictObject({ id, action: prose.min(1), expected: prose.min(1) }))
    .min(1)
    .max(80),
});
export const blockSchema = z.object({
  id,
  familyId: id,
  version: z.int(),
  definition,
  approvedAt: z.string(),
  approvedBy: z.string().nullable(),
});
export const publishBlock = z.strictObject({
  definition: definition.refine(validFunctionBlock),
  previousId: id.nullable(),
  confirmed: z.literal(true),
});
export type PublishBlock = z.infer<typeof publishBlock>;
const point = z.strictObject({ id, name: z.string(), version: z.int() });
const target = z.strictObject({
  deviceId: id,
  deviceName: z.string(),
  deviceVersion: z.int(),
  point: point.nullable(),
});
const item = z.strictObject({
  id,
  blockId: id,
  text: prose,
  parameters: z.array(z.strictObject({ id, value: clean })).max(80),
  references: z.array(z.strictObject({ id, target: target.nullable() })).max(80),
});
export const saveReport = z.strictObject({
  projectId: id,
  version: z.int().nonnegative(),
  items: z.array(item).max(1000),
});
export type SaveReport = z.infer<typeof saveReport>;
export const reportSchema = z.object({
  ...saveReport.shape,
  id,
  projectName: z.string(),
  controllerName: z.string(),
  savedAt: z.string(),
});
export const functionView = z.object({
  canEdit: z.boolean(),
  canPublish: z.boolean(),
  project: z.object({ id, name: z.string() }).nullable(),
  blocks: z.array(blockSchema),
  devices: z.array(point.extend({ points: z.array(point) })),
  report: reportSchema.nullable(),
  history: z.array(z.object({ version: z.int(), at: z.string(), by: z.string() })),
});
