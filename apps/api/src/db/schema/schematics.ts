import type { Schematic } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { bytea } from "./exports.ts";
import { projects } from "./projects.ts";

/** FA-806. Vom Server bestätigte Zuordnungen, getrennt vom editierbaren Zeichnungsinhalt. */
export type SchematicLink = {
  readonly positionId: string;
  readonly deviceId: string;
  readonly kind: "link" | "create";
  readonly userId: string;
  readonly confirmedAt: string;
};

export const projectSchematics = pgTable(
  "project_schematic",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),
    fileName: text("file_name").notNull(),
    original: bytea("original").notNull(),
    drawing: jsonb("drawing").$type<Schematic>().notNull(),
    links: jsonb("links").$type<ReadonlyArray<SchematicLink>>().notNull().default([]),
  },
  (t) => [
    foreignKey({
      name: "project_schematic_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete("cascade"),
    index("project_schematic_project_ix").on(t.tenantId, t.projectId),
    check("project_schematic_bytes_ck", sql`octet_length(${t.original}) between 1 and 20971520`),
    tenantPolicy("project_schematic"),
  ],
).enableRLS();
