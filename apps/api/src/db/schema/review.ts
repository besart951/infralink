import type { ControllerStatus, RevisionSnapshot } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { bacnetObjects } from "./objects.ts";
import { spsControllers } from "./structure.ts";
import { tenants } from "./tenancy.ts";

/**
 * Benannter Revisionsstand eines Controllers (Pflichtenheft 2.4, FA-703). Jede Freigabe und Abnahme hält alle
 * BACnet-Objekte fest; Revisionen sind unveränderlich und Grundlage für Vergleich und Export.
 */
export const controllerRevisions = pgTable(
  "controller_revision",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    /** Fortlaufend pro Controller, ab 0 (Rev. A). */
    number: integer("number").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    /** Status, mit dem der Stand festgehalten wurde (freigegeben Phase 3 oder abgenommen). */
    status: varchar("status", { length: 24 }).$type<ControllerStatus>().notNull(),
    createdBy: uuid("created_by"),
    snapshot: jsonb("snapshot").$type<RevisionSnapshot>().notNull(),
  },
  (t) => [
    unique("controller_revision_number_uq").on(t.tenantId, t.controllerId, t.number),
    foreignKey({
      name: "controller_revision_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }).onDelete("cascade"),
    tenantPolicy("controller_revision"),
  ],
).enableRLS();

/**
 * Bestätigte Abweichung von der Vorlage (PR-18): der Prüfer hat diesen Wert gesehen. Ändert sich der Wert, ist
 * die Bestätigung nicht mehr gültig.
 */
export const deviationConfirmations = pgTable(
  "deviation_confirmation",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    bacnetObjectId: uuid("bacnet_object_id").notNull(),
    /** Überschriebenes Feld oder «custom» für ein eigenes Objekt. */
    field: varchar("field", { length: 32 }).notNull(),
    value: text("value").notNull(),
    confirmedBy: uuid("confirmed_by").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: "deviation_confirmation_pk",
      columns: [t.tenantId, t.bacnetObjectId, t.field],
    }),
    foreignKey({
      name: "deviation_confirmation_object_fk",
      columns: [t.tenantId, t.bacnetObjectId],
      foreignColumns: [bacnetObjects.tenantId, bacnetObjects.id],
    }).onDelete("cascade"),
    tenantPolicy("deviation_confirmation"),
  ],
).enableRLS();

/**
 * Kommentar an Controller, Feldgerät oder Objekt (FA-705). Ziel und Name werden beim Schreiben festgehalten,
 * damit ein Kommentar ein gelöschtes Gerät überdauert.
 */
export const comments = pgTable(
  "comment",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    fieldDeviceId: uuid("field_device_id"),
    bacnetObjectId: uuid("bacnet_object_id"),
    /** Name des Ziels beim Schreiben, z. B. `B015_228_2111_BAA_R03Vtl14_AO01`. */
    targetName: text("target_name").notNull(),
    authorId: uuid("author_id").notNull(),
    text: text("text").notNull(),
    status: varchar("status", { length: 8 }).$type<"open" | "done">().notNull().default("open"),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "comment_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }).onDelete("cascade"),
    check("comment_status_ck", sql`${t.status} in ('open', 'done')`),
    check("comment_text_ck", sql`length(${t.text}) between 1 and 2000`),
    index("comment_controller_ix").on(t.tenantId, t.controllerId, t.status),
    tenantPolicy("comment"),
  ],
).enableRLS();
