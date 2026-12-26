import type { Schematic } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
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

export const REVISION_STATES = ["active", "review", "archived"] as const;
export const CASE_STATES = ["defer", "remove", "resolved"] as const;
export type PlanCase = {
  origin: string;
  previousId: string;
  label: string;
  action: (typeof CASE_STATES)[number];
  targetId: string | null;
  note: string;
};
export type SeriesHeading = { title: string; number: string; trade: string };

export const projectSchematics = pgTable(
  "project_schematic",
  {
    ...tenantColumns(),
    projectId: uuid("project_id").notNull(),
    fileName: text("file_name").notNull(),
    original: bytea("original").notNull(),
    seriesId: uuid("series_id").defaultRandom().notNull(),
    heading: jsonb("heading").$type<SeriesHeading>(),
    revisionIndex: text("revision_index").default("1").notNull(),
    status: text("status", { enum: REVISION_STATES }).default("active").notNull(),
    initialDrawing: jsonb("initial_drawing").$type<Schematic>(),
    cases: jsonb("cases").$type<ReadonlyArray<PlanCase>>().notNull().default([]),
    frozenLinks: jsonb("frozen_links"),
    revisionLog: jsonb("revision_log").$type<ReadonlyArray<string>>().notNull().default([]),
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
    uniqueIndex("project_schematic_series_index_uq").on(
      t.tenantId,
      t.projectId,
      t.seriesId,
      sql`lower(${t.revisionIndex})`,
    ),
    uniqueIndex("project_schematic_active_uq")
      .on(t.tenantId, t.projectId, t.seriesId)
      .where(sql`${t.status} = 'active'`),
    check(
      "project_schematic_status_ck",
      sql`${t.status} in ('active','review','archived') and (${t.status}='archived') = (${t.frozenLinks} is not null)`,
    ),
    tenantPolicy("project_schematic"),
  ],
).enableRLS();
