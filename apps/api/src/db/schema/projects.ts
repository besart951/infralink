import { sql } from "drizzle-orm";
import { check, date, pgTable, primaryKey, text, uuid, varchar } from "drizzle-orm/pg-core";
import { catalogVersions } from "./catalog.ts";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { controlCabinets } from "./structure.ts";
import { tenants } from "./tenancy.ts";

/** Projekt mit Zeitraum und Phase; bearbeitet ausgewählte Schaltschränke (FA-301, FA-302). */
export const projects = pgTable(
  "project",
  {
    ...tenantColumns(),
    name: text("name").notNull(),
    phase: varchar("phase", { length: 16 }).notNull().default("phase-3"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    catalogVersionId: uuid("catalog_version_id").references(() => catalogVersions.id),
  },
  (t) => [
    check("project_dates_ck", sql`${t.endDate} >= ${t.startDate}`),
    check("project_phase_ck", sql`${t.phase} in ('phase-3', 'phase-5')`),
    tenantPolicy("project"),
  ],
).enableRLS();

export const projectControlCabinets = pgTable(
  "project_control_cabinet",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    controlCabinetId: uuid("control_cabinet_id")
      .notNull()
      .references(() => controlCabinets.id),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.controlCabinetId] }),
    tenantPolicy("project_control_cabinet"),
  ],
).enableRLS();
