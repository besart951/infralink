import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./columns.ts";
import { fieldDevices } from "./objects.ts";
import { tenants } from "./tenancy.ts";

/**
 * Sperre pro Feldgerät inklusive seiner BACnet-Objekte (FA-706, ADR 0001 Abschnitt 5). Höchstens eine Sperre pro
 * Gerät; sie gehört einem Konto und der WebSocket-Verbindung, die sie geholt hat. Abgelaufene Sperren zählen nicht.
 */
export const fieldDeviceLocks = pgTable(
  "field_device_lock",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    fieldDeviceId: uuid("field_device_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** Verbindung, die die Sperre hält; beim Verbindungsende wird sie freigegeben. */
    connectionId: varchar("connection_id", { length: 64 }).notNull(),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ name: "field_device_lock_pk", columns: [t.tenantId, t.fieldDeviceId] }),
    foreignKey({
      name: "field_device_lock_device_fk",
      columns: [t.tenantId, t.fieldDeviceId],
      foreignColumns: [fieldDevices.tenantId, fieldDevices.id],
    }).onDelete("cascade"),
    index("field_device_lock_connection_ix").on(t.connectionId),
    tenantPolicy("field_device_lock"),
  ],
).enableRLS();

/**
 * Wer gerade wo arbeitet (Pflichtenheft 7.4): eine Zeile pro WebSocket-Verbindung, damit mehrere App-Instanzen
 * dieselbe Anzeige haben. Zeilen ohne Lebenszeichen seit 2 Minuten gelten als weg.
 */
export const presence = pgTable(
  "presence",
  {
    connectionId: varchar("connection_id", { length: 64 }).primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    userId: uuid("user_id").notNull(),
    controllerId: uuid("controller_id"),
    fieldDeviceId: uuid("field_device_id"),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("presence_controller_ix").on(t.tenantId, t.controllerId), tenantPolicy("presence")],
).enableRLS();
