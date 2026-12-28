import {
  CONTROLLER_ACTIONS,
  CONTROLLER_STATUSES,
  OVERRIDABLE_FIELDS,
  RULE_IDS,
  SEVERITIES,
  SNAPSHOT_FIELDS,
} from "@infralink/domain";
import { z } from "zod";
import { projectTemplateSchema } from "../project-templates/project-template.schemas.ts";

/** Schemas für Prüfen, Freigeben, Revisionen, Historie und Kommentare (Pflichtenheft 2.4, 4.7). */

const version = z.int().min(1);
const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !/[\r\n]/.test(value), "Keine Zeilenumbrüche");

export const actionBody = z.strictObject({
  action: z.enum(CONTROLLER_ACTIONS),
  version,
  /** Name der Revision bei Freigabe oder Abnahme; ohne Angabe ein Vorschlag wie «Rev. A Freigabe Phase 3». */
  revisionName: name.optional(),
  acceptanceToken: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type ActionBody = z.infer<typeof actionBody>;

const deviationField = z.enum([...OVERRIDABLE_FIELDS, "custom"]);

export const confirmBody = z.strictObject({
  items: z
    .array(
      z.strictObject({
        objectId: z.uuid(),
        field: deviationField,
        objectVersion: version,
      }),
    )
    .min(1)
    .max(5000),
});
export type ConfirmBody = z.infer<typeof confirmBody>;

export const commentBody = z.strictObject({
  fieldDeviceId: z.uuid().optional(),
  bacnetObjectId: z.uuid().optional(),
  text: z.string().trim().min(1).max(2000),
});
export type CommentBody = z.infer<typeof commentBody>;

export const commentStatusBody = z.strictObject({
  status: z.enum(["open", "done"]),
  version,
});
export type CommentStatusBody = z.infer<typeof commentStatusBody>;

// ── Antworten ────────────────────────────────────────────────────────────────

const findingSchema = z.object({
  rule: z.enum(RULE_IDS),
  severity: z.enum(SEVERITIES),
  message: z.string(),
  hint: z.string(),
  target: z.object({
    controller: z.string().optional(),
    fieldDevice: z.string().optional(),
    objectName: z.string().optional(),
    cabinet: z.string().optional(),
    plant: z.string().optional(),
    field: z.string().optional(),
  }),
});

const deviationSchema = z.object({
  objectId: z.uuid(),
  objectVersion: version,
  objectName: z.string(),
  fieldDevice: z.string(),
  field: deviationField,
  display: z.string(),
  confirmed: z.boolean(),
});

const deviationCounts = z.object({ total: z.int(), open: z.int() });

export const deviationPageSchema = z.object({
  counts: deviationCounts,
  rows: z.array(deviationSchema),
});

const revisionSchema = z.object({
  id: z.uuid(),
  number: z.int(),
  name: z.string(),
  status: z.enum(CONTROLLER_STATUSES),
  createdAt: z.iso.datetime(),
  objectCount: z.int(),
  b5Exportable: z.boolean(),
});

export const reviewStateSchema = z.object({
  controller: z.object({
    id: z.uuid(),
    status: z.enum(CONTROLLER_STATUSES),
    version: z.int(),
  }),
  actions: z.array(z.enum(CONTROLLER_ACTIONS)),
  findings: z.array(findingSchema),
  deviations: z.array(deviationSchema),
  deviationCounts,
  canConfirm: z.boolean(),
  canComment: z.boolean(),
  canReadHistory: z.boolean(),
  revisions: z.array(revisionSchema),
  openComments: z.int(),
  /** Projektvorlagen der Geräte, einmal zu bestätigen (PR-18). */
  projectTemplates: z.array(projectTemplateSchema),
  canConfirmTemplates: z.boolean(),
});

export const actionResultSchema = z.object({
  status: z.enum(CONTROLLER_STATUSES),
  version: z.int(),
  revision: revisionSchema.nullable(),
});

export const confirmResultSchema = z.object({ confirmed: z.int() });

export const revisionListSchema = z.array(revisionSchema);

const hwPoints = z.object({
  DO: z.int().optional(),
  AO: z.int().optional(),
  DI: z.int().optional(),
  AI: z.int().optional(),
});

const snapshotObjectSchema = z.object({
  id: z.uuid(),
  fieldDevice: z.string(),
  type: z.string(),
  address: z.int(),
  objectName: z.string(),
  description: z.string(),
  stateText: z.string().nullable(),
  notificationClass: z.int().nullable(),
  alarmDefinition: z.string().nullable(),
  refObject: z.string().nullable(),
  hwPoints,
  gmsVisible: z.boolean(),
  bmk: z.string().nullable(),
  unit: z.string().nullable(),
  remark: z.string().nullable(),
  size: z.string().nullable(),
  instanceNumber: z.int().nullable(),
  responsibility: z.string(),
});

const changeValue = z.union([z.string(), z.number(), z.boolean(), hwPoints, z.null()]);

export const comparisonSchema = z.object({
  totals: z.object({ added: z.int(), removed: z.int(), changed: z.int() }),
  from: z.object({ id: z.uuid(), name: z.string() }),
  to: z.object({ id: z.uuid().nullable(), name: z.string() }),
  added: z.array(snapshotObjectSchema),
  removed: z.array(snapshotObjectSchema),
  changed: z.array(
    z.object({
      before: snapshotObjectSchema,
      after: snapshotObjectSchema,
      changes: z.array(
        z.object({ field: z.enum(SNAPSHOT_FIELDS), from: changeValue, to: changeValue }),
      ),
    }),
  ),
});

const auditValues = z.record(
  z.string(),
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string()),
    z.record(z.string(), z.string()),
  ]),
);

export const historySchema = z.object({
  entries: z.array(
    z.object({
      id: z.int(),
      at: z.iso.datetime(),
      entity: z.string(),
      entityId: z.uuid().nullable(),
      operation: z.string(),
      actorName: z.string().nullable(),
      oldValues: auditValues.nullable(),
      newValues: auditValues.nullable(),
    }),
  ),
  truncated: z.boolean(),
});

const commentSchema = z.object({
  id: z.uuid(),
  controllerId: z.uuid(),
  fieldDeviceId: z.uuid().nullable(),
  bacnetObjectId: z.uuid().nullable(),
  targetName: z.string(),
  text: z.string(),
  status: z.enum(["open", "done"]),
  authorName: z.string(),
  createdAt: z.iso.datetime(),
  resolvedByName: z.string().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  version: z.int(),
});

export const commentListSchema = z.array(commentSchema);
export const commentResultSchema = z.object({ id: z.uuid(), version: z.int() });

/** CSV als JSON, damit der generierte Client sie typisiert liefert; die Oberfläche speichert sie als Datei. */
export const csvExportSchema = z.object({ fileName: z.string(), content: z.string() });
