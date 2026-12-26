import {
  BACNET_OBJECT_TYPES,
  EDIT_SCOPES,
  isInvalidRoomCode,
  OVERRIDABLE_FIELDS,
  RESPONSIBILITIES,
  RULE_IDS,
  SEVERITIES,
} from "@infralink/domain";
import { z } from "zod";

/** Schemas der Feldgeräte-API (Pflichtenheft 4.5, 4.6). */

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), "Keine Zeilenumbrüche");
const nullableText = (max: number) => text(max).nullable();
const address = z.string().regex(/^[A-Z]{2}\d{2,3}$/, "Adresse wie AO01 oder NC007");
const version = z.int().min(1);
const hwPoints = z.strictObject({
  DO: z.int().min(0).max(32_767).optional(),
  AO: z.int().min(0).max(32_767).optional(),
  DI: z.int().min(0).max(32_767).optional(),
  AI: z.int().min(0).max(32_767).optional(),
});

const placeholderValues = z.record(
  address,
  z.strictObject({
    alarmDefinition: z.array(text(200)).max(20).optional(),
    remark: z.array(text(200)).max(20).optional(),
  }),
);

/** Werte eines Objekts; fehlende Felder: aus Vorlage bzw. gespeichertem Stand, `null`: leer (FA-506). */
const objectValuesSchema = z.strictObject({
  textFix: text(120).optional(),
  textIndividual: nullableText(120).optional(),
  stateText: nullableText(2000).optional(),
  notificationClass: z.int().min(0).max(255).nullable().optional(),
  alarmDefinition: nullableText(2000).optional(),
  gmsVisible: z.boolean().optional(),
  refObject: nullableText(40).optional(),
  hwPoints: hwPoints.optional(),
  unit: nullableText(20).optional(),
  remark: nullableText(2000).optional(),
  bmk: nullableText(40).optional(),
  responsibility: z.enum(RESPONSIBILITIES).optional(),
  instanceNumber: z.int().min(0).max(4_194_302).nullable().optional(),
  size: nullableText(200).optional(),
});

const customObjectSchema = objectValuesSchema.extend({
  type: z.enum(BACNET_OBJECT_TYPES),
  address: z.int().min(1).max(999),
});

const code3 = z.string().regex(/^[A-Za-z0-9]{3}$/, "Dreistellig, z. B. Vtl oder R03");

export const createDeviceBody = z.strictObject({
  plantId: z.uuid(),
  mstpDeviceId: z.uuid().nullable().default(null),
  systemPart: code3.refine(
    (code) => !isInvalidRoomCode(code),
    "Raum oder Zone von R01–R99 bzw. Z01–Z99 angeben",
  ),
  apparatus: code3,
  templatePattern: z.string().min(3).max(16),
  /** Variante aus den Projektvorlagen des Projekts (FA-410). */
  projectTemplateId: z.uuid().nullable().default(null),
  position: z.int().min(1).max(99).optional(),
  textIndividual: nullableText(120).default(null),
  roomNumber: nullableText(40).default(null),
  bmk: nullableText(40).default(null),
  enabledOptionals: z.array(address).max(200).default([]),
  placeholderValues: placeholderValues.default({}),
});
export type CreateDeviceBody = z.infer<typeof createDeviceBody>;

const specification = z.strictObject({
  supplier: text(80).optional(),
  make: text(80).optional(),
  model: text(80).optional(),
  kind: text(80).optional(),
  size: text(40).optional(),
  mountingLocation: text(80).optional(),
  phases: text(20).optional(),
  currentType: text(20).optional(),
  current: text(20).optional(),
  power: text(20).optional(),
  speed: text(20).optional(),
});

export const saveDeviceBody = z.strictObject({
  version,
  position: z.int().min(1).max(99),
  textIndividual: nullableText(120),
  roomNumber: nullableText(40),
  bmk: nullableText(40),
  responsibility: z.enum(RESPONSIBILITIES),
  enabledOptionals: z.array(address).max(200),
  placeholderValues,
  specification,
  objectValues: z.record(address, objectValuesSchema),
  customObjects: z.array(customObjectSchema).max(200),
});
export type SaveDeviceBody = z.infer<typeof saveDeviceBody>;

export const versionBody = z.strictObject({ version });
export type VersionBody = z.infer<typeof versionBody>;

// FA-514: Versionen in derselben Reihenfolge wie die IDs.
const bulkSelection = {
  ids: z.array(z.uuid()).min(1).max(20_000),
  versions: z.array(version).min(1).max(20_000),
};

export const bulkBody = z.discriminatedUnion("field", [
  z.strictObject({
    ...bulkSelection,
    field: z.literal("gmsVisible"),
    value: z.boolean(),
  }),
  z.strictObject({
    ...bulkSelection,
    field: z.literal("responsibility"),
    value: z.enum(RESPONSIBILITIES),
  }),
  z.strictObject({
    ...bulkSelection,
    field: z.literal("notificationClass"),
    value: z.int().min(0).max(255).nullable(),
  }),
  z.strictObject({
    ...bulkSelection,
    field: z.enum(["bmk", "remark", "unit", "stateText"]),
    value: nullableText(2000),
  }),
]);
export type BulkBody = z.infer<typeof bulkBody>;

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

const objectRowSchema = z.object({
  id: z.uuid(),
  fieldDeviceId: z.uuid(),
  type: z.enum(BACNET_OBJECT_TYPES),
  address: z.int(),
  objectName: z.string(),
  description: z.string(),
  textFix: z.string(),
  textIndividual: z.string().nullable(),
  stateText: z.string().nullable(),
  notificationClass: z.int().nullable(),
  alarmDefinition: z.string().nullable(),
  refObject: z.string().nullable(),
  hwPoints: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
  gmsVisible: z.boolean(),
  bmk: z.string().nullable(),
  unit: z.string().nullable(),
  remark: z.string().nullable(),
  size: z.string().nullable(),
  instanceNumber: z.int().nullable(),
  responsibility: z.enum(RESPONSIBILITIES),
  origin: z.enum(["template", "custom"]),
  overrides: z.array(z.enum(OVERRIDABLE_FIELDS)),
  version: z.int(),
});

const counters = z.object({
  types: z.record(z.enum(BACNET_OBJECT_TYPES), z.int()),
  hw: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
});

const deviceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  plantId: z.uuid(),
  plantCode: z.int(),
  mstpDeviceId: z.uuid().nullable(),
  systemPart: z.string(),
  apparatus: z.string(),
  position: z.int(),
  roomNumber: z.string().nullable(),
  textIndividual: z.string().nullable(),
  bmk: z.string().nullable(),
  responsibility: z.enum(RESPONSIBILITIES),
  templatePattern: z.string(),
  templateVersion: z.int(),
  /** Projektvorlage (ADR 0006); `templateVersion` ist dann ihre Revision. */
  projectTemplateId: z.uuid().nullable(),
  latestTemplateVersion: z.int().nullable(),
  /** Anzeige der Vorlage, bei Projektvorlagen mit Variante, z. B. «AaaVerNN · Variante 2» (FA-410). */
  templateLabel: z.string(),
  objectCount: z.int(),
  deviationCount: z.int(),
  hwObjectCount: z.int(),
  openPlaceholders: z.int(),
  b4: z.enum(["ok", "retiring", "pending", "missing"]),
  /** Wer das Gerät gerade bearbeitet (FA-706). */
  lockedBy: z.object({ userId: z.uuid(), name: z.string(), expiresAt: z.string() }).nullable(),
  version: z.int(),
});

export const deviceListSchema = z.object({
  devices: z.array(deviceSummarySchema),
  counters,
  canEdit: z.array(z.enum(EDIT_SCOPES)),
});

const optionalSchema = z.object({
  address: z.string(),
  textFix: z.string(),
  group: z.string().nullable(),
});

const openPlaceholderSchema = z.object({
  address: z.string(),
  field: z.enum(["alarmDefinition", "remark"]),
  open: z.int(),
  text: z.string(),
});

const templateChangeSchema = z.object({
  kind: z.enum(["added", "removed", "changed"]),
  address: z.string(),
  fields: z.array(z.string()),
});

export const deviceDetailSchema = z.object({
  device: deviceSummarySchema
    .omit({
      latestTemplateVersion: true,
      templateLabel: true,
      objectCount: true,
      deviationCount: true,
      hwObjectCount: true,
      openPlaceholders: true,
      b4: true,
      lockedBy: true,
    })
    .extend({
      controllerId: z.uuid(),
      catalogVersionId: z.uuid(),
      enabledOptionals: z.array(z.string()),
      placeholderValues: z.record(
        z.string(),
        z.object({
          alarmDefinition: z.array(z.string()).optional(),
          remark: z.array(z.string()).optional(),
        }),
      ),
      specification: z.record(z.string(), z.string()),
    }),
  objects: z.array(objectRowSchema),
  templateValues: z.record(
    z.string(),
    z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  ),
  optionals: z.array(optionalSchema),
  openPlaceholders: z.array(openPlaceholderSchema),
  findings: z.array(findingSchema),
  update: z
    .object({
      latestVersion: z.int(),
      changes: z.array(templateChangeSchema),
      conflicts: z.array(z.object({ address: z.string(), field: z.string() })),
    })
    .nullable(),
  canEdit: z.array(z.enum(EDIT_SCOPES)),
});

const templateSchema = z.object({
  pattern: z.string(),
  title: z.string(),
  category: z.string(),
  version: z.int(),
  objectCount: z.int(),
  optionalCount: z.int(),
});

export const deviceOptionsSchema = z.object({
  catalogVersion: z.object({ id: z.uuid(), label: z.string(), number: z.int() }),
  plants: z.array(z.object({ id: z.uuid(), code: z.int(), name: z.string() })),
  systemParts: z.array(z.object({ code: z.string(), name: z.string() })),
  rooms: z.array(z.object({ code: z.string(), roomNumber: z.string(), name: z.string() })),
  apparatus: z.array(z.object({ code: z.string(), name: z.string() })),
  templates: z.array(templateSchema),
  /** Varianten aus den Projektvorlagen (FA-410). */
  projectTemplates: z.array(
    templateSchema.extend({ id: z.uuid(), label: z.string(), confirmed: z.boolean() }),
  ),
  position: z.int().nullable(),
  mstpDevices: z.array(z.object({ id: z.uuid(), gaDevice: z.string() })),
});

export const previewSchema = z.object({
  previewKey: z.string(),
  fieldDeviceName: z.string(),
  position: z.int(),
  objects: z.array(
    z.object({
      type: z.enum(BACNET_OBJECT_TYPES),
      address: z.int(),
      objectName: z.string(),
      description: z.string(),
      notificationClass: z.int().nullable(),
      hwPoints: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
      origin: z.enum(["template", "custom"]),
    }),
  ),
  openPlaceholders: z.array(openPlaceholderSchema),
  optionals: z.array(optionalSchema),
  b4: z.enum(["ok", "retiring", "pending", "missing"]),
});

export const objectPageSchema = z.object({
  total: z.int(),
  rows: z.array(objectRowSchema),
});

export const bulkResultSchema = z.object({ updated: z.int() });
export const createdDeviceSchema = z.object({ id: z.uuid(), version: z.int() });
