import type { CompanyType, ProjectAccess } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { authUsers } from "./auth.ts";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";
import { tenants } from "./tenancy.ts";

/** Firma mit Typ Bauherr, Planer oder Unternehmer (FA-102). */
export const companies = pgTable(
  "company",
  {
    ...tenantColumns(),
    name: text("name").notNull(),
    type: varchar("type", { length: 16 }).$type<CompanyType>().notNull(),
  },
  (t) => [
    unique("company_tenant_key").on(t.tenantId, t.id),
    unique("company_name_uq").on(t.tenantId, t.name),
    check("company_type_ck", sql`${t.type} in ('owner', 'planner', 'contractor')`),
    tenantPolicy("company"),
  ],
).enableRLS();

/**
 * Mitgliedschaft eines Kontos in einem Mandanten: genau eine Firma pro Mandant, Admin oder Mitarbeitende
 * (Pflichtenheft 2.3, FA-105). Das Konto selbst ist mandantenübergreifend (`auth_user`).
 */
export const tenantMembers = pgTable(
  "tenant_member",
  {
    ...tenantColumns(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull(),
    /** Name aus der Einladung; Mandanten sehen nie den Namen, den ein anderer Mandant vergeben hat. */
    displayName: text("display_name").notNull(),
    isAdmin: boolean("is_admin").notNull().default(false),
  },
  (t) => [
    unique("tenant_member_user_key").on(t.tenantId, t.userId),
    foreignKey({
      name: "tenant_member_company_fk",
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
    }),
    index("tenant_member_company_ix").on(t.companyId),
    index("tenant_member_user_ix").on(t.userId),
    tenantPolicy("tenant_member"),
  ],
).enableRLS();

/** Zuweisung zu einem Projekt für Planer, Unternehmer und Lesezugriff (FA-104). */
export const projectMembers = pgTable(
  "project_member",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id").notNull(),
    access: varchar("access", { length: 16 }).$type<ProjectAccess>().notNull(),
  },
  (t) => [
    primaryKey({ name: "project_member_pk", columns: [t.tenantId, t.projectId, t.userId] }),
    foreignKey({
      name: "project_member_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "project_member_member_fk",
      columns: [t.tenantId, t.userId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.userId],
    }).onDelete("cascade"),
    check("project_member_access_ck", sql`${t.access} in ('edit', 'read-only')`),
    index("project_member_user_ix").on(t.userId),
    tenantPolicy("project_member"),
  ],
).enableRLS();
