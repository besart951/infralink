import type { ProjectTemplateStatus, TemplateObject } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { b4Requests, catalogVersions } from "./catalog.ts";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";

/**
 * Projektvorlage: Variante einer Katalogvorlage oder neue Vorlage für einen Apparat ohne Katalogeintrag; wirkt nur im
 * Projekt (FA-409 bis FA-413, ADR 0006). Objekte im Format der Katalogvorlage.
 */
export const projectTemplates = pgTable(
  "project_template",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),
    pattern: varchar("pattern", { length: 16 }).notNull(),
    variant: smallint("variant").notNull(),
    title: text("title").notNull(),
    category: text("category").notNull().default(""),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    position: varchar("position", { length: 2 }).notNull(),
    /** Katalogversion und Vorlagenversion der Basis; leer bei neuem Apparat (FA-411). */
    baseCatalogVersionId: uuid("base_catalog_version_id"),
    baseVersion: integer("base_version"),
    revision: integer("revision").notNull().default(1),
    objects: jsonb("objects").$type<ReadonlyArray<TemplateObject>>().notNull(),
    status: varchar("status", { length: 16 })
      .$type<ProjectTemplateStatus>()
      .notNull()
      .default("open"),
    confirmedBy: uuid("confirmed_by"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** Bestätigt wurde diese Revision (PR-18); Geräte auf älteren Revisionen zeigt die Prüfansicht. */
    confirmedRevision: integer("confirmed_revision"),
    b4RequestId: uuid("b4_request_id"),
    createdBy: uuid("created_by"),
  },
  (t) => [
    unique("project_template_tenant_key").on(t.tenantId, t.id),
    unique("project_template_variant_uq").on(t.tenantId, t.projectId, t.pattern, t.variant),
    foreignKey({
      name: "project_template_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    foreignKey({
      name: "project_template_base_catalog_fk",
      columns: [t.tenantId, t.baseCatalogVersionId],
      foreignColumns: [catalogVersions.tenantId, catalogVersions.id],
    }),
    foreignKey({
      name: "project_template_b4_request_fk",
      columns: [t.tenantId, t.b4RequestId],
      foreignColumns: [b4Requests.tenantId, b4Requests.id],
    }).onDelete("set null"),
    check("project_template_variant_ck", sql`${t.variant} >= 2`),
    check("project_template_status_ck", sql`${t.status} in ('open', 'confirmed')`),
    check(
      "project_template_base_ck",
      sql`(${t.baseCatalogVersionId} is null) = (${t.baseVersion} is null)`,
    ),
    index("project_template_project_ix").on(t.projectId),
    tenantPolicy("project_template"),
  ],
).enableRLS();

/**
 * Unveränderlicher Stand jeder Revision einer Projektvorlage: Feldgeräte merken sich ihre Revision, und ein Update
 * zeigt den Unterschied zur Revision, aus der das Gerät entstand (FA-405, FA-412, ADR 0006).
 */
export const projectTemplateRevisions = pgTable(
  "project_template_revision",
  {
    ...tenantColumns(),
    projectTemplateId: uuid("project_template_id").notNull(),
    revision: integer("revision").notNull(),
    title: text("title").notNull(),
    objects: jsonb("objects").$type<ReadonlyArray<TemplateObject>>().notNull(),
  },
  (t) => [
    unique("project_template_revision_uq").on(t.tenantId, t.projectTemplateId, t.revision),
    foreignKey({
      name: "project_template_revision_template_fk",
      columns: [t.tenantId, t.projectTemplateId],
      foreignColumns: [projectTemplates.tenantId, projectTemplates.id],
    }).onDelete("cascade"),
    tenantPolicy("project_template_revision"),
  ],
).enableRLS();
