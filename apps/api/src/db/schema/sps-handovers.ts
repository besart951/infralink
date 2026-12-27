import type { HandoverSheet } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  integer,
  check,
  foreignKey,
  jsonb,
  pgTable,
  unique,
  uniqueIndex,
  uuid,
  text,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { controllerRevisions } from "./review.ts";
import { projects } from "./projects.ts";
import { spsControllers } from "./structure.ts";

/** FA-818 · Herstellerneutrale Übergabe. Die SPS-Revisionsnummer ist ausschliesslich bei Freigabe oder Abnahme belegt. */
export const spsHandovers = pgTable(
  "sps_handover",
  {
    ...tenantColumns(),
    projectId: uuid("project_id"),
    controllerId: uuid("controller_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    name: text("name").notNull(),
    controllerName: text("controller_name").notNull(),
    projectName: text("project_name").notNull(),
    revisionNumber: integer("revision_number"),
    sheets: jsonb("sheets").$type<Array<HandoverSheet>>().notNull(),
  },
  (t) => [
    uniqueIndex("sps_handover_global_uq")
      .on(t.tenantId, t.controllerId, t.version)
      .where(sql`${t.projectId} is null`),
    check(
      "sps_handover_scope_ck",
      sql`${t.projectId} is not null or ${t.revisionNumber} is not null`,
    ),
    unique("sps_handover_source_uq").on(t.tenantId, t.controllerId, t.id),
    unique("sps_handover_version_uq").on(t.tenantId, t.projectId, t.controllerId, t.version),
    foreignKey({
      name: "sps_handover_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    foreignKey({
      name: "sps_handover_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),
    unique("sps_handover_revision_uq").on(t.tenantId, t.controllerId, t.revisionNumber),
    foreignKey({
      name: "sps_handover_revision_fk",
      columns: [t.tenantId, t.controllerId, t.revisionNumber],
      foreignColumns: [
        controllerRevisions.tenantId,
        controllerRevisions.controllerId,
        controllerRevisions.number,
      ],
    }),
    check("sps_handover_name_ck", sql`length(trim(${t.name})) between 1 and 120`),
    check("sps_handover_version_ck", sql`${t.version}>0`),
    tenantPolicy("sps_handover"),
  ],
).enableRLS();
