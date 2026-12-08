import type { TemplateObject } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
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
import { tenantColumns, tenantPolicy } from "./columns.ts";

/**
 * Katalogversion für Vorlagen, B2, B3, B4 und Anlageart-Bereiche. Veröffentlichte Versionen sind unveränderlich;
 * ein Trigger in der Migration verhindert Änderungen an ihnen und ihren Einträgen (FA-402, FA-403).
 */
export const catalogVersions = pgTable(
  "catalog_version",
  {
    ...tenantColumns(),
    number: integer("number").notNull(),
    label: text("label").notNull(),
    status: varchar("status", { length: 16 }).notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    unique("catalog_version_number_uq").on(t.tenantId, t.number),
    check("catalog_version_status_ck", sql`${t.status} in ('draft', 'published')`),
    tenantPolicy("catalog_version"),
  ],
).enableRLS();

function catalogVersionId() {
  return uuid("catalog_version_id")
    .notNull()
    .references(() => catalogVersions.id, { onDelete: "cascade" });
}

/** Vorlage der «Definition AT Funktionen» mit Basis- und optionalen Objekten (FA-401). */
export const objectDataTemplates = pgTable(
  "object_data_template",
  {
    ...tenantColumns(),
    catalogVersionId: catalogVersionId(),
    pattern: varchar("pattern", { length: 16 }).notNull(),
    title: text("title").notNull(),
    templateVersion: integer("template_version").notNull(),
    objects: jsonb("objects").$type<ReadonlyArray<TemplateObject>>().notNull(),
  },
  (t) => [
    unique("template_pattern_uq").on(t.catalogVersionId, t.pattern),
    tenantPolicy("object_data_template"),
  ],
).enableRLS();

/** B2: Zustandstexte. */
export const stateTexts = pgTable(
  "state_text",
  {
    ...tenantColumns(),
    catalogVersionId: catalogVersionId(),
    reference: integer("reference").notNull(),
    text: text("text").notNull(),
  },
  (t) => [unique("state_text_uq").on(t.catalogVersionId, t.reference), tenantPolicy("state_text")],
).enableRLS();

/** B3: Meldeklassen. */
export const notificationClasses = pgTable(
  "notification_class",
  {
    ...tenantColumns(),
    catalogVersionId: catalogVersionId(),
    number: smallint("number").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    unique("notification_class_uq").on(t.catalogVersionId, t.number),
    tenantPolicy("notification_class"),
  ],
).enableRLS();

/** Anlageart-Bereiche, z. B. 1111–1399 Klima- und Lüftungsanlagen (PR-08). */
export const plantCodeRanges = pgTable(
  "plant_code_range",
  {
    ...tenantColumns(),
    catalogVersionId: catalogVersionId(),
    fromCode: smallint("from_code").notNull(),
    toCode: smallint("to_code").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    check("plant_code_range_ck", sql`${t.fromCode} <= ${t.toCode}`),
    tenantPolicy("plant_code_range"),
  ],
).enableRLS();

/** B4: erlaubte Kombination Anlageteil + Apparat pro Anlageart-Bereich (PR-06, PR-07). */
export const b4Combinations = pgTable(
  "b4_combination",
  {
    ...tenantColumns(),
    catalogVersionId: catalogVersionId(),
    fromCode: smallint("from_code").notNull(),
    toCode: smallint("to_code").notNull(),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("active"),
  },
  (t) => [
    unique("b4_combination_uq").on(
      t.catalogVersionId,
      t.fromCode,
      t.toCode,
      t.systemPart,
      t.apparatus,
    ),
    check("b4_combination_status_ck", sql`${t.status} in ('active', 'retiring')`),
    tenantPolicy("b4_combination"),
  ],
).enableRLS();
