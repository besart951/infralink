import type { NamingScheme } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { integer, jsonb, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const ownTenant = sql`id = nullif(current_setting('app.tenant_id', true), '')::uuid`;

/**
 * Mandant mit eigenem Namensschema, eigenen Katalogen und Stammdaten (FA-101).
 * Die Anwendung liest und ändert nur den eigenen Mandanten; anlegen und löschen nur der Betrieb.
 */
export const tenants = pgTable(
  "tenant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    namingScheme: jsonb("naming_scheme").$type<NamingScheme>().notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    pgPolicy("tenant_read_own", { as: "permissive", for: "select", using: ownTenant }),
    pgPolicy("tenant_update_own", {
      as: "permissive",
      for: "update",
      using: ownTenant,
      withCheck: ownTenant,
    }),
  ],
).enableRLS();
