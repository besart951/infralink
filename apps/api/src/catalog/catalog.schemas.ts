import { BACNET_OBJECT_TYPES, MAX_TEMPLATE_HW_COUNT, RESPONSIBILITIES } from "@infralink/domain";
import { z } from "zod";

const version = z.int().positive();
const code3 = z.string().regex(/^[A-Za-z0-9]{3}$/);
const label = z.string().trim().min(1).max(120);

export const catalogVersionSchema = z.object({
  id: z.uuid(),
  number: z.int(),
  label: z.string(),
  status: z.enum(["draft", "published"]),
  publishedAt: z.string().nullable(),
  version: z.int(),
});

const hwPoints = z.object({
  DO: z.int().min(0).max(MAX_TEMPLATE_HW_COUNT).optional(),
  AO: z.int().min(0).max(MAX_TEMPLATE_HW_COUNT).optional(),
  DI: z.int().min(0).max(MAX_TEMPLATE_HW_COUNT).optional(),
  AI: z.int().min(0).max(MAX_TEMPLATE_HW_COUNT).optional(),
});

/** Objekt einer Vorlage (FA-401, FA-408); NC-Adressen dreistellig = Meldeklasse. */
export const templateObjectSchema = z.strictObject({
  type: z.enum(BACNET_OBJECT_TYPES),
  address: z.int().min(1).max(999),
  textFix: z.string().trim().max(120),
  stateText: z.string().trim().max(2000).optional(),
  notificationClass: z.int().min(0).max(255).optional(),
  alarmDefinition: z.string().trim().max(2000).optional(),
  refObject: z.string().trim().max(40).optional(),
  hwPoints,
  unit: z.string().trim().max(20).optional(),
  remark: z.string().trim().max(2000).optional(),
  gmsVisible: z.boolean(),
  optional: z.boolean(),
  optionalGroup: z.string().trim().max(200).optional(),
  responsibility: z.enum(RESPONSIBILITIES),
});

export const templateSchema = z.object({
  pattern: z.string(),
  title: z.string(),
  category: z.string(),
  version: z.int(),
  systemPart: z.string(),
  apparatus: z.string(),
  position: z.string(),
  objects: z.array(templateObjectSchema),
});

const combinationSchema = z.object({
  from: z.int(),
  to: z.int(),
  systemPart: z.string(),
  apparatus: z.string(),
});

export const catalogContentSchema = z.object({
  version: catalogVersionSchema,
  templates: z.array(templateSchema),
  stateTexts: z.array(z.object({ reference: z.int(), text: z.string() })),
  notificationClasses: z.array(
    z.object({ number: z.int(), name: z.string(), category: z.string() }),
  ),
  systemParts: z.array(z.object({ code: z.string(), name: z.string() })),
  apparatus: z.array(z.object({ code: z.string(), name: z.string() })),
  plantCodeRanges: z.array(z.object({ from: z.int(), to: z.int(), name: z.string() })),
  combinations: z.array(
    combinationSchema.extend({
      status: z.enum(["active", "retiring"]),
      origin: z.enum(["master", "request"]),
    }),
  ),
});

export const createDraftBody = z.strictObject({ label });
export type CreateDraftBody = z.infer<typeof createDraftBody>;
export const publishBody = z.strictObject({ version });
export type PublishBody = z.infer<typeof publishBody>;

export const saveTemplateBody = z.strictObject({
  title: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60),
  objects: z.array(templateObjectSchema).max(200),
  /** Version des Entwurfs: wer ändert, hat den neuesten Stand gesehen. */
  version,
});
export type SaveTemplateBody = z.infer<typeof saveTemplateBody>;

export const combinationStatusBody = z.strictObject({
  from: z.int().min(1000).max(9999),
  to: z.int().min(1000).max(9999),
  systemPart: code3,
  apparatus: code3,
  status: z.enum(["active", "retiring"]),
  version,
});
export type CombinationStatusBody = z.infer<typeof combinationStatusBody>;

const templateChangeSchema = z.object({
  kind: z.enum(["added", "removed", "changed"]),
  address: z.string(),
  fields: z.array(z.string()),
});

export const catalogImportReportSchema = z.object({
  counts: z.object({
    templates: z.int(),
    stateTexts: z.int(),
    notificationClasses: z.int(),
    combinations: z.int(),
    plantCodeRanges: z.int(),
  }),
  templates: z.object({
    added: z.array(z.string()),
    changed: z.array(
      z.object({
        pattern: z.string(),
        title: z.string(),
        titleChanged: z.boolean(),
        changes: z.array(templateChangeSchema),
      }),
    ),
    removed: z.array(z.string()),
    unchanged: z.int(),
  }),
  combinations: z.object({
    added: z.array(combinationSchema),
    retiring: z.array(combinationSchema),
    reactivated: z.array(combinationSchema),
    keptFromRequests: z.array(combinationSchema),
  }),
  stateTexts: z.object({ added: z.int(), changed: z.int(), removed: z.int() }),
  notificationClasses: z.object({ added: z.int(), changed: z.int(), removed: z.int() }),
  plantCodeRanges: z.object({ added: z.int(), changed: z.int(), removed: z.int() }),
  issues: z.array(z.object({ sheet: z.string(), row: z.int(), message: z.string() })),
  version: catalogVersionSchema.nullable(),
});

const deviceUseSchema = z.object({
  fieldDeviceId: z.uuid(),
  controllerId: z.uuid(),
  cabinetId: z.uuid(),
  deviceName: z.string(),
  templatePattern: z.string(),
  templateVersion: z.int(),
});

export const outdatedDeviceSchema = deviceUseSchema.extend({
  latestVersion: z.int(),
  changes: z.array(templateChangeSchema),
});

export const replacementSchema = deviceUseSchema.extend({
  reason: z.enum(["retiring", "template-removed"]),
});

export const b4RequestSchema = z.object({
  id: z.uuid(),
  plantCode: z.int(),
  systemPart: z.string(),
  apparatus: z.string(),
  reason: z.string(),
  status: z.enum(["open", "approved", "rejected"]),
  fieldDeviceId: z.uuid().nullable(),
  requestedBy: z.uuid().nullable(),
  decisionNote: z.string().nullable(),
  decidedAt: z.string().nullable(),
  catalogVersionId: z.uuid().nullable(),
  createdAt: z.string(),
  version: z.int(),
});

export const createB4RequestBody = z.strictObject({
  plantCode: z.int().min(1111).max(9999),
  systemPart: code3,
  apparatus: code3,
  reason: z.string().trim().min(3).max(1000),
  fieldDeviceId: z.uuid().nullable().default(null),
});
export type CreateB4RequestBody = z.infer<typeof createB4RequestBody>;

export const decideB4RequestBody = z.strictObject({
  approve: z.boolean(),
  note: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .default(null)
    .transform((value) => (value === "" ? null : value)),
  version,
});
export type DecideB4RequestBody = z.infer<typeof decideB4RequestBody>;

export const bindCatalogBody = z.strictObject({ catalogVersionId: z.uuid(), version });
export type BindCatalogBody = z.infer<typeof bindCatalogBody>;
