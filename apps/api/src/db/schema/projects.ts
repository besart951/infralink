import type { ProjectPhase, ProjectStatus } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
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
    phase: varchar("phase", { length: 16 }).$type<ProjectPhase>().notNull().default("phase-3"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    catalogVersionId: uuid("catalog_version_id"),
    /** Aktiv, bis es abgeschlossen wird; Abschliessen gibt die Schaltschränke frei (FA-304). */
    status: varchar("status", { length: 16 }).$type<ProjectStatus>().notNull().default("open"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    unique("project_tenant_key").on(t.tenantId, t.id),
    foreignKey({
      name: "project_catalog_version_fk",
      columns: [t.tenantId, t.catalogVersionId],
      foreignColumns: [catalogVersions.tenantId, catalogVersions.id],
    }),
    check("project_dates_ck", sql`${t.endDate} >= ${t.startDate}`),
    check("project_phase_ck", sql`${t.phase} in ('phase-3', 'phase-5')`),
    check("project_status_ck", sql`${t.status} in ('open', 'closed')`),
    index("project_catalog_version_ix").on(t.catalogVersionId),
    tenantPolicy("project"),
  ],
).enableRLS();

export const projectControlCabinets = pgTable(
  "project_control_cabinet",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    projectId: uuid("project_id").notNull(),
    controlCabinetId: uuid("control_cabinet_id").notNull(),
  },
  (t) => [
    primaryKey({
      name: "project_control_cabinet_pk",
      columns: [t.tenantId, t.projectId, t.controlCabinetId],
    }),
    foreignKey({
      name: "project_cabinet_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "project_cabinet_control_cabinet_fk",
      columns: [t.tenantId, t.controlCabinetId],
      foreignColumns: [controlCabinets.tenantId, controlCabinets.id],
    }),
    index("project_cabinet_control_cabinet_ix").on(t.controlCabinetId),
    tenantPolicy("project_control_cabinet"),
  ],
).enableRLS();
