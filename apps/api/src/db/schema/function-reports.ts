import type { FunctionItem } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, unique, uuid, text } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";
import { spsControllers } from "./structure.ts";

/** FA-817 · Eingefrorene Anwendung unveränderlicher Freigaben im Projekt. */
export const functionReports = pgTable(
  "function_report",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),
    controllerId: uuid("controller_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    projectName: text("project_name").notNull(),
    controllerName: text("controller_name").notNull(),
    items: jsonb("items").$type<Array<FunctionItem>>().notNull(),
  },
  (t) => [
    unique("function_report_version_uq").on(t.tenantId, t.projectId, t.controllerId, t.version),
    foreignKey({
      name: "function_report_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    foreignKey({
      name: "function_report_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),

    check("function_report_version_ck", sql`${t.version}>0`),
    tenantPolicy("function_report"),
  ],
).enableRLS();
