import { COMPANY_TYPES, PROJECT_ACCESS } from "@infralink/domain";
import { z } from "zod";

const name = z.string().trim().min(1).max(120);

export const tenantSchema = z.object({
  tenantId: z.uuid(),
  tenantName: z.string(),
  companyId: z.uuid(),
  companyType: z.enum(COMPANY_TYPES),
  isAdmin: z.boolean(),
});

export const companySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: z.enum(COMPANY_TYPES),
  version: z.int(),
});

export const memberSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.string(),
  companyId: z.uuid(),
  companyType: z.enum(COMPANY_TYPES),
  isAdmin: z.boolean(),
  version: z.int(),
});

export const createCompanySchema = z.strictObject({ name, type: z.enum(COMPANY_TYPES) });
export type CreateCompany = z.infer<typeof createCompanySchema>;

export const renameCompanySchema = z.strictObject({ name, version: z.int().positive() });
export type RenameCompany = z.infer<typeof renameCompanySchema>;

export const inviteSchema = z.strictObject({
  email: z.email().max(254),
  name,
  companyId: z.uuid(),
  isAdmin: z.boolean().default(false),
});
export type Invite = z.infer<typeof inviteSchema>;

export const updateMemberSchema = z.strictObject({
  isAdmin: z.boolean(),
  version: z.int().positive(),
});
export type UpdateMember = z.infer<typeof updateMemberSchema>;

export const projectAccessSchema = z.strictObject({ access: z.enum(PROJECT_ACCESS) });
export type ProjectAccessBody = z.infer<typeof projectAccessSchema>;

export const tenantSettingsSchema = z.object({ id: z.uuid(), name: z.string(), version: z.int() });

export const renameTenantSchema = z.strictObject({ name, version: z.int().positive() });
export type RenameTenant = z.infer<typeof renameTenantSchema>;

/** Eigenes Konto mit Kürzel für Spalte AV im B5-Export (FA-106). */
export const accountSchema = z.object({
  name: z.string(),
  email: z.string(),
  code: z.string().nullable(),
  /** Kürzel, das im Export erscheint: eigenes oder Teil der E-Mail vor dem @. */
  effectiveCode: z.string(),
});

export const updateAccountSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9._-]*$/, "Nur Buchstaben, Ziffern, Punkt, Bindestrich und Unterstrich"),
});
export type UpdateAccount = z.infer<typeof updateAccountSchema>;
