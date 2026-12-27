import type { MaterialLine, MaterialTotal } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, unique, uuid, text } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";

/** FA-819 · Projektbezogener, unveränderlicher Auszug */
export const materialReports = pgTable(
  "material_report",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),

    createdBy: uuid("created_by").notNull(),
    name: text("name").notNull(),
    projectName: text("project_name").notNull(),
    lines: jsonb("lines").$type<Array<MaterialLine>>().notNull(),
    totals: jsonb("totals").$type<Array<MaterialTotal>>().notNull(),
  },
  (t) => [
    unique("material_report_version_uq").on(t.tenantId, t.projectId, t.version),
    foreignKey({
      name: "material_report_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),

    unique("material_report_tenant_project_uq").on(t.tenantId, t.projectId, t.id),
    check("material_report_name_ck", sql`length(trim(${t.name})) between 1 and 120`),
    check("material_report_version_ck", sql`${t.version}>0`),
    tenantPolicy("material_report"),
  ],
).enableRLS();
