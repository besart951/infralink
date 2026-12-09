import { sql } from "drizzle-orm";
import {
  bigserial,
  customType,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { AuditValues } from "./audit-values.ts";
import { currentTenant, tenantPolicy } from "./columns.ts";
import { tenants } from "./tenancy.ts";

/** Transaktions-ID (`xid8`) als Text, wie PostgreSQL sie liefert. */
const xid8 = customType<{ data: string; driverData: string }>({ dataType: () => "xid8" });

/**
 * Outbox für Live-Updates (ADR 0001 Abschnitt 5, FA-707): jede schreibende Transaktion legt ihr Ereignis
 * in derselben Transaktion ab; ein Trigger meldet es nach dem Commit per NOTIFY. Aufbewahrung 7 Tage.
 *
 * `seq` hat Lücken, solange ältere Transaktionen noch offen sind. Nachholen liefert deshalb nur Ereignisse,
 * deren `tx_id` älter ist als die älteste noch laufende Transaktion (`pg_snapshot_xmin`), sonst ginge ein
 * spät committetes Ereignis mit kleinerer Nummer verloren.
 */
export const domainEvents = pgTable(
  "domain_event",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    txId: xid8("tx_id")
      .notNull()
      .default(sql`pg_current_xact_id()`),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    projectId: uuid("project_id"),
    /** Wer das Ereignis erhält (ADR 0004): tenant, admins, building-group, cabinet oder project mit ID. */
    visibility: varchar("visibility", { length: 16 }).notNull().default("admins"),
    visibilityId: uuid("visibility_id"),
    actorId: uuid("actor_id"),
    entity: varchar("entity", { length: 32 }).notNull(),
    entityId: uuid("entity_id"),
    operation: varchar("operation", { length: 16 }).notNull(),
    version: integer("version"),
    changedFields: text("changed_fields").array(),
    /** Geltungsbereich einer Massenänderung, z. B. alle Objekte einer Gebäudegruppe. */
    scope: jsonb("scope").$type<Readonly<Record<string, string>>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("domain_event_tenant_seq_ix").on(t.tenantId, t.seq),
    index("domain_event_created_ix").on(t.createdAt),
    tenantPolicy("domain_event"),
  ],
).enableRLS();

/**
 * Audit-Log jeder Änderung mit Wer, Wann, Alt, Neu (FA-704). Unveränderlich: kein Fremdschlüssel mit Kaskade,
 * die Anwendung darf nur einfügen und lesen, Trigger verhindern UPDATE, DELETE und TRUNCATE.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    actorId: uuid("actor_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    entity: varchar("entity", { length: 32 }).notNull(),
    entityId: uuid("entity_id"),
    operation: varchar("operation", { length: 16 }).notNull(),
    oldValues: jsonb("old_values").$type<AuditValues>(),
    newValues: jsonb("new_values").$type<AuditValues>(),
  },
  (t) => [
    index("audit_log_entity_ix").on(t.tenantId, t.entity, t.entityId, t.at),
    // Historie (FA-704): entfernte Objekte eines Feldgeräts, Feldgeräte eines Controllers, Massenänderungen.
    index("audit_log_object_device_ix")
      .on(t.tenantId, sql`(${t.oldValues} ->> 'fieldDeviceId')`)
      .where(sql`${t.entity} = 'bacnet_object'`),
    index("audit_log_device_controller_ix")
      .on(
        t.tenantId,
        sql`coalesce(${t.newValues} ->> 'controllerId', ${t.oldValues} ->> 'controllerId')`,
      )
      .where(sql`${t.entity} = 'field_device'`),
    index("audit_log_scope_controller_ix")
      .on(t.tenantId, sql`(${t.newValues} -> 'scope' ->> 'controllerId')`)
      .where(sql`${t.entityId} is null`),
    pgPolicy("audit_log_read", {
      as: "permissive",
      for: "select",
      using: sql`tenant_id = ${currentTenant}`,
    }),
    pgPolicy("audit_log_insert", {
      as: "permissive",
      for: "insert",
      withCheck: sql`tenant_id = ${currentTenant}`,
    }),
  ],
).enableRLS();
