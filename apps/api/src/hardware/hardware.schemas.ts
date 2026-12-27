import { HW_POINTS } from "@infralink/domain";
import { z } from "zod";
const text = z
  .string()
  .trim()
  .max(100)
  .regex(/^[^\p{Cc}]*$/u);
const point = z.strictObject({
  objectId: z.uuid(),
  kind: z.enum(HW_POINTS),
  ordinal: z.int().min(1).max(32_767),
});
const channel = z.strictObject({
  id: z.uuid(),
  code: text.min(1),
  terminal: text,
  connection: text,
  kind: z.enum(HW_POINTS),
  reserve: z.boolean(),
  target: point.nullable(),
});
const moduleList = z
  .array(
    z.strictObject({
      id: z.uuid(),
      slot: text.min(1),
      label: text.min(1),
      channels: z.array(channel).min(1).max(1024),
    }),
  )
  .max(1024);
const needsSchema = z.array(
  z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    counts: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
  }),
);
export const saveHardware = z.strictObject({
  version: z.int().nonnegative(),
  sourceKey: z.string().length(64),
  modules: moduleList,
});
export type SaveHardware = z.infer<typeof saveHardware>;
export const hardwareView = z.object({
  ...saveHardware.shape,
  needs: needsSchema,
  canEdit: z.boolean(),
  canReadHistory: z.boolean(),
  expiredPoints: z.array(z.string()),
  previousNames: z.record(z.string(), z.string()),
});
export const hardwareHistory = z.array(
  z.object({ version: z.int(), at: z.string(), by: z.string().nullable() }),
);
