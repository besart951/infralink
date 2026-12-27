import type { LabelProfile } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";
import { spsControllers } from "./structure.ts";

/** FA-815 · Die ID identifiziert eine unveränderliche Fassung, familyId das Profil. */
export const labelProfiles = pgTable(
  "label_profile",
  {
    ...tenantColumns(),
    familyId: uuid("family_id").defaultRandom().notNull(),
    controllerId: uuid("controller_id"),
    projectId: uuid("project_id"),
    definition: jsonb("definition").$type<LabelProfile>().notNull(),
    approvedBy: uuid("approved_by").notNull(),
  },
  (t) => [
    unique("label_profile_release_uq").on(t.tenantId, t.familyId, t.version),
    uniqueIndex("label_profile_name_uq")
      .on(
        t.tenantId,
        sql`(${t.definition}->>'scope')`,
        sql`(coalesce(${t.projectId}::text,${t.controllerId}::text,''))`,
        sql`lower(${t.definition}->>'name')`,
        sql`lower(${t.definition}->>'purpose')`,
      )
      .where(sql`${t.version} = 1`),
    check(
      "label_profile_scope_ck",
      sql`${t.version}>0 and case ${t.definition}->>'scope' when 'controller' then ${t.controllerId} is not null and ${t.projectId} is null when 'project' then ${t.projectId} is not null and ${t.controllerId} is null when 'tenant' then ${t.projectId} is null and ${t.controllerId} is null else false end`,
    ),
    foreignKey({
      name: "label_profile_sps_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),
    foreignKey({
      name: "label_profile_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    tenantPolicy("label_profile"),
  ],
).enableRLS();
