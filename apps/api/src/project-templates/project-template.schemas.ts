import { PROJECT_TEMPLATE_STATUSES } from "@infralink/domain";
import { z } from "zod";
import { templateObjectSchema } from "../catalog/catalog.schemas.ts";

const version = z.int().positive();
const objects = z.array(templateObjectSchema).min(1).max(200);
const title = z.string().trim().min(1).max(200);

export const createProjectTemplateBody = z.discriminatedUnion("kind", [
  z.strictObject({
    /** Variante einer Katalogvorlage (FA-409, FA-410). */
    kind: z.literal("variant"),
    basePattern: z.string().trim().min(1).max(16),
    title: title.optional(),
    objects: objects.optional(),
  }),
  z.strictObject({
    /** Neuer Apparat ohne Katalogvorlage, mit B4-Antrag (FA-411). */
    kind: z.literal("new"),
    pattern: z.string().trim().min(6).max(16),
    title,
    category: z.string().trim().max(120).default(""),
    objects,
    plantCode: z.int().min(1000).max(9999),
    /** Anlageteil der B4-Kombination, z. B. R01 für Räume; ohne Angabe der aus dem Muster. */
    b4SystemPart: z.string().trim().min(3).max(3).optional(),
    reason: z.string().trim().min(1).max(2000),
  }),
]);
export type CreateProjectTemplateBody = z.infer<typeof createProjectTemplateBody>;

export const updateProjectTemplateBody = z.strictObject({ version, title, objects });
export type UpdateProjectTemplateBody = z.infer<typeof updateProjectTemplateBody>;

export const projectTemplateVersionBody = z.strictObject({ version });
export type ProjectTemplateVersionBody = z.infer<typeof projectTemplateVersionBody>;

const changeSchema = z.object({
  kind: z.enum(["added", "removed", "changed"]),
  address: z.string(),
  fields: z.array(z.string()),
});

export const projectTemplateSchema = z.object({
  id: z.uuid(),
  version: z.int(),
  projectId: z.uuid(),
  pattern: z.string(),
  variant: z.int(),
  label: z.string(),
  title: z.string(),
  category: z.string(),
  systemPart: z.string(),
  apparatus: z.string(),
  position: z.string(),
  revision: z.int(),
  baseVersion: z.int().nullable(),
  status: z.enum(PROJECT_TEMPLATE_STATUSES),
  confirmedAt: z.string().nullable(),
  /** Bestätigte Revision (PR-18). */
  confirmedRevision: z.int().nullable(),
  b4RequestId: z.uuid().nullable(),
  deviceCount: z.int(),
  olderDeviceCount: z.int(),
  objects: z.array(templateObjectSchema),
  changes: z.array(changeSchema),
  latestBase: z.object({ version: z.int(), changes: z.array(changeSchema) }).nullable(),
});

export const projectTemplateListSchema = z.object({
  templates: z.array(projectTemplateSchema),
  canEdit: z.boolean(),
  canConfirm: z.boolean(),
});
