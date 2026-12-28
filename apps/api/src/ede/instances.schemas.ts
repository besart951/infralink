import {
  BACNET_OBJECT_TYPES,
  INSTANCE_ORIGINS,
  INSTANCE_STATES,
  MAX_DEVICE_INSTANCE,
} from "@infralink/domain";
import { z } from "zod";

const instance = z.int().min(0).max(MAX_DEVICE_INSTANCE);
const type = z.enum(BACNET_OBJECT_TYPES);
const printable = z.string().regex(/^[^\p{Cc}\p{Cs}]+$/u);
const name = printable.min(1).max(512).regex(/\S/);
const checksum = z.string().regex(/^[0-9a-f]{64}$/);
const origin = z.enum(INSTANCE_ORIGINS);

/** Interne Schnittstelle T-32. Den Namen nie trimmen oder normalisieren. */
export const extractSchema = z.strictObject({
  controller: z.string().regex(/^[A-Z]{3}$/),
  deviceInstance: instance,
  objects: z
    .array(
      z.strictObject({
        objectName: name,
        type,
        instanceNumber: instance,
        stateTexts: z.array(z.string().max(1024)).max(65_535).optional(),
        unitCode: z.int().nonnegative().nullable().optional(),
      }),
    )
    .min(1)
    .max(100_000),
});
export const sourceSchema = z.strictObject({
  kind: origin,
  revision: printable.trim().min(1).max(160),
  confirmed: z.literal(true),
});
export const decisionSchema = z.strictObject({
  fingerprint: checksum,
  choice: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("bulk") }),
    z.strictObject({
      kind: z.literal("single"),
      position: z.int().positive(),
      targetName: name,
      reason: printable.trim().min(1).max(500),
    }),
  ]),
});
export type InstanceSource = z.infer<typeof sourceSchema>;
export type InstanceDecision = z.infer<typeof decisionSchema>;

const assigned = z.object({
  position: z.int(),
  objectId: z.uuid(),
  targetName: name,
  sourceName: name,
  previous: instance.nullable(),
  type,
  instanceNumber: instance,
  reason: z.string().nullable(),
});
const receipt = z.object({
  version: z.int(),
  createdAt: z.iso.datetime(),
  author: z.string(),
  kind: origin,
  revision: z.string(),
  deviceInstance: instance,
  checksum,
  count: z.int(),
});
export const instanceHistory = receipt.extend({ assignments: z.array(assigned) });
export const instanceSummary = z.object({
  controller: z.string(),
  deviceInstance: instance,
  canEdit: z.boolean(),
  canPreview: z.boolean(),
  total: z.int(),
  confirmed: z.int(),
  history: z.array(receipt),
});
export const instanceView = z.object({
  fingerprint: checksum,
  checksum,
  controller: z.string(),
  deviceInstance: instance,
  rows: z.array(
    z.object({
      position: z.int(),
      sourceName: name,
      type,
      instanceNumber: instance,
      targetName: name.nullable(),
      previous: instance.nullable(),
      state: z.enum(INSTANCE_STATES),
    }),
  ),
  missing: z.array(z.object({ objectName: name, type, instanceNumber: instance.nullable() })),
});
export const importResult = z.object({ version: z.int(), count: z.int() });
