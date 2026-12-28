import {
  CHECKS,
  EVIDENCE_STATES,
  PILOT_AREAS,
  PILOT_VOTES,
  PRIORITIES,
  COMPARISON_MODES,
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
const nonnegativeDuration = z.number().finite().nonnegative();
const measurements = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("load"),
    objects: z.int().positive(),
    controllers: z.int().positive(),
    listMs: nonnegativeDuration,
    createMs: nonnegativeDuration,
    exportMs: nonnegativeDuration,
    importMs: nonnegativeDuration,
    liveMs: nonnegativeDuration,
  }),
  z.strictObject({
    kind: z.literal("recovery"),
    lossSeconds: nonnegativeDuration,
    serviceSeconds: nonnegativeDuration,
  }),
]);
const evidence = z.strictObject({
  kind: z.literal("evidence"),
  check: z.enum(CHECKS),
  state: z.enum(EVIDENCE_STATES),
  basis: text,
  responsible: role,
  reference: reference.nullable(),
  result: text,
  follows: z.int().positive().nullable(),
  next: text.nullable(),
  measurements: measurements.nullable(),
  comparisonId: z.uuid().nullable(),
});
const assessment = z.strictObject({
  kind: z.literal("assessment"),
  positive: z.boolean(),
  basis: text,
  reference,
  reason: text,
  responsible: role,
  fallback: text,
  areas: z
    .array(
      z.strictObject({
        area: z.enum(PILOT_AREAS),
        vote: z.enum(PILOT_VOTES),
        scope: text,
        excel: text,
        task: text,
        responsible: role,
        priority: z.enum(PRIORITIES),
        due: z.iso.date().nullable(),
      }),
    )
    .length(PILOT_AREAS.length),
});
const proof = z.object({
  id: z.uuid(),
  controllerId: z.uuid(),
  name: z.string(),
  deviceInstance: z.int(),
  deliveryVersion: z.int(),
  version: z.int(),
  mode: z.enum(COMPARISON_MODES),
  reference: z.string(),
  ok: z.boolean(),
});
const action = z.discriminatedUnion("kind", [
  start,
  evidence,
  assessment,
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
  comparisons: z.array(proof),
});
