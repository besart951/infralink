import {
  PILOT_ROLES,
  PILOT_MODES,
  PILOT_CHECKSUM_PATTERN,
  PILOT_CODE_PATTERN,
} from "@infralink/domain";
import { z } from "zod";

const text = z.string().trim().min(1).max(500);
const reference = z.string().trim().min(1).max(120);
const role = z.enum(PILOT_ROLES);
const target = z.strictObject({
  cabinetId: z.uuid(),
  cabinetNumber: text,
  controllers: z.array(z.strictObject({ id: z.uuid(), name: text, deviceInstance: z.int() })),
});
const document = z.strictObject({
  date: z.iso.date(),
  revision: text,
  reference,
  checksum: z.string().regex(PILOT_CHECKSUM_PATTERN),
});
const start = z.strictObject({
  kind: z.literal("start"),
  mode: z.enum(PILOT_MODES),
  authorized: z.boolean(),
  target,
  from: z.iso.date(),
  until: z.iso.date(),
  environment: text,
  agreement: reference,
  software: text,
  catalog: text,
  scope: text,
  exceptions: text,
  plants: document,
  b5: document,
  control: document,
  approved: text,
  restore: reference,
  stopCriteria: text,
  fallback: text,
  contacts: z
    .array(z.strictObject({ role, reference: reference.nullable() }))
    .max(PILOT_ROLES.length),
});
const decision = { basis: text, reason: text, reference };
const action = z.discriminatedUnion("kind", [
  start,
  z.strictObject({
    kind: z.literal("conflict"),
    subject: text,
    current: text,
    incoming: text,
    responsible: role,
    channel: text,
    reference,
  }),
  z.strictObject({
    kind: z.literal("clarify"),
    conflict: z.int().positive(),
    result: text,
    reference,
  }),
  z.strictObject({ kind: z.literal("stop"), ...decision }),
  z.strictObject({ kind: z.literal("rollback"), ...decision }),
  z.strictObject({ kind: z.literal("resume"), ...decision, retest: reference }),
]);
const code = z.string().regex(PILOT_CODE_PATTERN);
export const appendSchema = z.strictObject({
  code,
  version: z.int().nonnegative().max(2_147_483_646),
  action,
});
export type PilotRequest = z.infer<typeof appendSchema>;
export const entrySchema = z.object({
  code,
  version: z.int().positive(),
  action,
  createdAt: z.iso.datetime(),
  author: z.string(),
});
export const journalSchema = z.object({
  project: z.string(),
  editable: z.boolean(),
  targets: z.array(target),
  entries: z.array(entrySchema),
});
