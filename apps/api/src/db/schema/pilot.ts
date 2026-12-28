import type { PilotAction } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projects } from "./projects.ts";

/** FA-826 · Die erste Version ist der Auftrag, alle weiteren sind unveränderliche Folgeeinträge. */
export const pilotEntries = pgTable(
  "pilot_entry",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),
    code: text("code").notNull(),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
    action: jsonb("action").$type<PilotAction>().notNull(),
  },
  (t) => [
    unique("pilot_entry_no_uq").on(t.tenantId, t.projectId, t.code, t.version),
    foreignKey({
      name: "pilot_entry_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    check(
      "pilot_entry_valid_ck",
      sql`${t.version} > 0 and ${t.code} ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'
      and jsonb_typeof(${t.action})='object' and jsonb_typeof(${t.action}->'kind') is not distinct from 'string'
      and ((${t.version}=1)=(${t.action}->>'kind'='start'))`,
    ),
    tenantPolicy("pilot_entry"),
  ],
).enableRLS();
