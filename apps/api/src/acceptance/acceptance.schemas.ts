import { z } from "zod";
import { DEFECT_ACTIONS, DEFECT_LEVELS, DEFECT_STAGES, INSPECTION_KINDS } from "@infralink/domain";
import { inspectionEntry, inspectionSource } from "../inspections/inspections.schemas.ts";

const token = z.string().regex(/^[0-9a-f]{64}$/);
const note = z
  .string()
  .trim()
  .min(1)
  .max(1200)
  .regex(/^(?:[^\p{Cc}]|[\n\r\t])*$/u);
const title = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[^\p{Cc}]+$/u);
const kinds = z
  .array(z.enum(INSPECTION_KINDS))
  .min(1)
  .max(INSPECTION_KINDS.length)
  .refine((xs) => new Set(xs).size === xs.length);
const due = z.iso.date().nullable();
const id = z.string().min(1).max(210);
const account = z.object({ id: z.uuid(), name: z.string() });
const criteria = z.object({ sourceId: z.uuid(), reference: title, kinds, allowMajor: z.boolean() });
const approved = criteria.extend({ version: z.int() });
const coverage = z.array(
  z.object({ kind: z.enum(INSPECTION_KINDS), total: z.int(), open: z.int() }),
);
const item = z.object({
  id,
  sourceId: z.uuid(),
  title: z.string(),
  severity: z.enum(DEFECT_LEVELS).nullable(),
  stage: z.enum(DEFECT_STAGES),
  responsible: account.nullable(),
  due,
  exception: z.int().nullable(),
  failure: z.int(),
});
const stamp = z.object({ version: z.int(), at: z.string(), author: z.string(), by: z.uuid() });
const decision = stamp.extend({ action: z.enum(DEFECT_ACTIONS), note, item });
const receipt = stamp.extend({
  revision: z.int(),
  name: z.string(),
  criteria: approved,
  coverage,
  rounds: z.array(z.object({ sourceId: z.uuid(), version: z.int() })),
  items: z.array(item),
});
const line = z.object({
  item,
  hold: z.string().nullable(),
  late: z.boolean(),
  archived: z.boolean(),
  problem: inspectionEntry.nullable(),
  latest: inspectionEntry.nullable(),
  actions: z.object({
    assess: z.boolean(),
    ready: z.boolean(),
    resolve: z.boolean(),
    waive: z.boolean(),
  }),
  trail: z.array(decision),
});
export const acceptanceView = z.object({
  token,
  projectId: z.uuid().nullable(),
  required: z.boolean(),
  accepted: z.boolean(),
  owner: z.boolean(),
  canReport: z.boolean(),
  sources: z.array(inspectionSource),
  team: z.array(account.extend({ owner: z.boolean() })),
  criteria: approved.nullable(),
  coverage,
  previewId: z.uuid().nullable(),
  preview: coverage,
  releases: z.array(stamp.extend({ criteria })),
  receipts: z.array(receipt),
  blocks: z.array(z.string()),
  blocked: z.int(),
  open: z.int(),
  overdue: z.int(),
  total: z.int(),
  items: z.array(line),
});
export const acceptanceFilter = z.object({
  q: z.string().trim().max(160).default(""),
  offset: z.int().min(0).default(0),
  filter: z.enum(["all", "open", "blocked", "late", "resolved"]).default("all"),
  sourceId: z.uuid().optional(),
});
export const submitAcceptance = z.discriminatedUnion("action", [
  z.strictObject({ token, action: z.literal("approve"), ...criteria.shape }),
  z.strictObject({ token, action: z.literal("report"), sourceId: z.uuid(), title, note }),
  z.strictObject({
    token,
    action: z.literal("assess"),
    id,
    severity: z.enum(DEFECT_LEVELS),
    responsibleId: z.uuid().nullable(),
    due,
    note,
  }),
  z.strictObject({ token, action: z.literal("ready"), id, note }),
  z.strictObject({ token, action: z.literal("resolve"), id, note }),
  z.strictObject({ token, action: z.literal("waive"), id, note }),
]);
export const acceptanceSaved = z.object({ version: z.int() });
export type AcceptanceFilter = z.infer<typeof acceptanceFilter>;
export type AcceptanceInput = z.infer<typeof submitAcceptance>;
