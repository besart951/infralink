import { sql } from "drizzle-orm";
import { integer, pgPolicy, timestamp, uuid } from "drizzle-orm/pg-core";
import { tenants } from "./tenancy.ts";

/**
 * Gemeinsame Spalten jeder Mandantentabelle (ADR 0001 Abschnitt 2): ID, Mandant, Version für die
 * optimistische Sperre, Zeitstempel in UTC. Der Mandant wird nie gelöscht, solange Daten auf ihn zeigen;
 * gelöscht wird ein Mandant nur über die Wartungsfunktion `delete_tenant` (Migration 0001).
 */
export function tenantColumns() {
  return {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  };
}

/** Mandanten-ID der laufenden Transaktion, gesetzt mit `set_config('app.tenant_id', …, true)`. */
export const currentTenant = sql`nullif(current_setting('app.tenant_id', true), '')::uuid`;

/**
 * Row Level Security: Zeilen anderer Mandanten sind weder lesbar noch schreibbar (FA-101).
 * Ohne gesetzte Mandanten-ID liefert jede Abfrage nichts. Fremdschlüssel umgehen RLS; deshalb verweisen
 * alle Fremdschlüssel zusammen mit `tenant_id` auf `(tenant_id, id)` der Elterntabelle.
 */
export function tenantPolicy(table: string) {
  return pgPolicy(`${table}_tenant_isolation`, {
    as: "permissive",
    for: "all",
    using: sql`tenant_id = ${currentTenant}`,
    withCheck: sql`tenant_id = ${currentTenant}`,
  });
}
