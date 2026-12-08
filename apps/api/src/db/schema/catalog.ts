import type { B4EntryOrigin, B4EntryStatus, TemplateObject } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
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
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";

export const CATALOG_VERSION_STATUSES = ["draft", "published"] as const;
export type CatalogVersionStatus = (typeof CATALOG_VERSION_STATUSES)[number];

/**
 * Katalogversion für Vorlagen, B2, B3, B4 und Anlageart-Bereiche. Veröffentlichte Versionen sind unveränderlich;
 * Trigger in der Migration verhindern Änderungen an ihnen und ihren Einträgen (FA-402, FA-403).
 */
export const catalogVersions = pgTable(
  "catalog_version",
  {
    ...tenantColumns(),
    number: integer("number").notNull(),
    label: text("label").notNull(),
    status: varchar("status", { length: 16 })
      .$type<CatalogVersionStatus>()
      .notNull()
      .default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Nummer der veröffentlichten Version, von der ein Entwurf ausgeht; veröffentlicht wird nur auf ihr (FA-403). */
    baseNumber: integer("base_number"),
  },
  (t) => [
    unique("catalog_version_tenant_key").on(t.tenantId, t.id),
    unique("catalog_version_number_uq").on(t.tenantId, t.number),
    check("catalog_version_status_ck", sql`${t.status} in ('draft', 'published')`),
    tenantPolicy("catalog_version"),
  ],
).enableRLS();

/** Gemeinsame Spalten und Fremdschlüssel der Katalogeinträge. */
function catalogEntryColumns() {
  return { ...tenantColumns(), catalogVersionId: uuid("catalog_version_id").notNull() };
}

function catalogEntryKey(
  table: string,
  t: { readonly tenantId: AnyPgColumn; readonly catalogVersionId: AnyPgColumn },
) {
  return [
    foreignKey({
      name: `${table}_catalog_version_fk`,
      columns: [t.tenantId, t.catalogVersionId],
      foreignColumns: [catalogVersions.tenantId, catalogVersions.id],
    }).onDelete("cascade"),
    index(`${table}_catalog_version_ix`).on(t.catalogVersionId),
    tenantPolicy(table),
  ];
}

/** Vorlage der «Definition AT Funktionen» mit Basis- und optionalen Objekten (FA-401). */
export const objectDataTemplates = pgTable(
  "object_data_template",
  {
    ...catalogEntryColumns(),
    pattern: varchar("pattern", { length: 16 }).notNull(),
    title: text("title").notNull(),
    /** Kategorie der Bibliothek: Apparat aus B4, z. B. «Pumpe» (FA-555, geklärt am 8.12.2026). */
    category: text("category").notNull().default(""),
    templateVersion: integer("template_version").notNull(),
    objects: jsonb("objects").$type<ReadonlyArray<TemplateObject>>().notNull(),
  },
  (t) => [
    unique("object_data_template_uq").on(t.tenantId, t.catalogVersionId, t.pattern),
    ...catalogEntryKey("object_data_template", t),
  ],
).enableRLS();

/** B2: Zustandstexte. */
export const stateTexts = pgTable(
  "state_text",
  {
    ...catalogEntryColumns(),
    reference: integer("reference").notNull(),
    text: text("text").notNull(),
  },
  (t) => [
    unique("state_text_uq").on(t.tenantId, t.catalogVersionId, t.reference),
    ...catalogEntryKey("state_text", t),
  ],
).enableRLS();

/** B3: Meldeklassen. */
export const notificationClasses = pgTable(
  "notification_class",
  {
    ...catalogEntryColumns(),
    number: smallint("number").notNull(),
    name: text("name").notNull(),
    /** Ereigniskategorie aus B3, z. B. «Personenalarme». */
    category: text("category").notNull().default(""),
  },
  (t) => [
    unique("notification_class_uq").on(t.tenantId, t.catalogVersionId, t.number),
    ...catalogEntryKey("notification_class", t),
  ],
).enableRLS();

/**
 * Anlageart-Bereiche, z. B. 1111–1399 Klima- und Lüftungsanlagen (PR-08). Bereiche dürfen sich überlappen,
 * weil B4 Teilbereiche führt (5411–5499 mit 5411–5449).
 */
export const plantCodeRanges = pgTable(
  "plant_code_range",
  {
    ...catalogEntryColumns(),
    fromCode: smallint("from_code").notNull(),
    toCode: smallint("to_code").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    check("plant_code_range_ck", sql`${t.fromCode} <= ${t.toCode}`),
    ...catalogEntryKey("plant_code_range", t),
  ],
).enableRLS();

/** B4: erlaubte Kombination Anlageteil + Apparat pro Anlageart-Bereich (PR-06, PR-07). */
export const b4Combinations = pgTable(
  "b4_combination",
  {
    ...catalogEntryColumns(),
    fromCode: smallint("from_code").notNull(),
    toCode: smallint("to_code").notNull(),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    status: varchar("status", { length: 16 }).$type<B4EntryStatus>().notNull().default("active"),
    /** Aus der Mastervorlage oder aus einem freigegebenen Antrag; Letztere überstehen einen Import (FA-407). */
    origin: varchar("origin", { length: 16 }).$type<B4EntryOrigin>().notNull().default("master"),
  },
  (t) => [
    unique("b4_combination_uq").on(
      t.tenantId,
      t.catalogVersionId,
      t.fromCode,
      t.toCode,
      t.systemPart,
      t.apparatus,
    ),
    check("b4_combination_range_ck", sql`${t.fromCode} <= ${t.toCode}`),
    check("b4_combination_status_ck", sql`${t.status} in ('active', 'retiring')`),
    check("b4_combination_origin_ck", sql`${t.origin} in ('master', 'request')`),
    ...catalogEntryKey("b4_combination", t),
  ],
).enableRLS();

export const DESIGNATION_KINDS = ["system-part", "apparatus"] as const;
export type DesignationKind = (typeof DESIGNATION_KINDS)[number];

/** B4 Bezeichnung: Text zu Anlageteil und Apparat, z. B. Pue = «Pumpe» (Description, Pflichtenheft 3.4). */
export const designations = pgTable(
  "designation",
  {
    ...catalogEntryColumns(),
    kind: varchar("kind", { length: 16 }).$type<DesignationKind>().notNull(),
    code: varchar("code", { length: 3 }).notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    unique("designation_uq").on(t.tenantId, t.catalogVersionId, t.kind, t.code),
    check("designation_kind_ck", sql`${t.kind} in ('system-part', 'apparatus')`),
    ...catalogEntryKey("designation", t),
  ],
).enableRLS();

export const B4_REQUEST_STATUSES = ["open", "approved", "rejected"] as const;
export type B4RequestStatus = (typeof B4_REQUEST_STATUSES)[number];

/**
 * B4-Antrag für eine fehlende Kombination (FA-406). Freigabe erzeugt eine neue B4-Version, Ablehnung verlangt die
 * Umstellung betroffener Geräte (FA-407).
 */
export const b4Requests = pgTable(
  "b4_request",
  {
    ...tenantColumns(),
    plantCode: smallint("plant_code").notNull(),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    reason: text("reason").notNull(),
    requestedBy: uuid("requested_by"),
    fieldDeviceId: uuid("field_device_id"),
    status: varchar("status", { length: 16 }).$type<B4RequestStatus>().notNull().default("open"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    catalogVersionId: uuid("catalog_version_id"),
  },
  (t) => [
    unique("b4_request_tenant_key").on(t.tenantId, t.id),
    foreignKey({
      name: "b4_request_catalog_version_fk",
      columns: [t.tenantId, t.catalogVersionId],
      foreignColumns: [catalogVersions.tenantId, catalogVersions.id],
    }),
    check("b4_request_status_ck", sql`${t.status} in ('open', 'approved', 'rejected')`),
    check("b4_request_plant_code_ck", sql`${t.plantCode} between 1000 and 9999`),
    index("b4_request_status_ix").on(t.tenantId, t.status),
    index("b4_request_catalog_version_ix").on(t.catalogVersionId),
    tenantPolicy("b4_request"),
  ],
).enableRLS();
