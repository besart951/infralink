import type { FieldDeviceSpecification, PlaceholderValues } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { mstpDevices, plants, spsControllers } from "./structure.ts";

/**
 * Feldgerät: gehört zu Controller (bzw. MS/TP-Gerät) und Anlage, erzeugt aus einer Vorlagenversion.
 * Die Raum-Nr. gehört zum Feldgerät, nie zum BACnet-Objekt (AGENTS.md).
 */
export const fieldDevices = pgTable(
  "field_device",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id")
      .notNull()
      .references(() => spsControllers.id, { onDelete: "cascade" }),
    mstpDeviceId: uuid("mstp_device_id").references(() => mstpDevices.id, { onDelete: "cascade" }),
    plantId: uuid("plant_id")
      .notNull()
      .references(() => plants.id),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    position: smallint("position").notNull(),
    roomNumber: text("room_number"),
    textIndividual: text("text_individual"),
    bmk: text("bmk"),
    responsibility: char("responsibility", { length: 1 }).notNull().default("P"),
    templatePattern: varchar("template_pattern", { length: 16 }).notNull(),
    templateVersion: integer("template_version").notNull(),
    enabledOptionals: text("enabled_optionals")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    placeholderValues: jsonb("placeholder_values")
      .$type<Readonly<Record<string, PlaceholderValues>>>()
      .notNull()
      .default({}),
    specification: jsonb("specification").$type<FieldDeviceSpecification>().notNull().default({}),
  },
  (t) => [
    // Gleicher Feldgerätename im Controller ist verboten (PR-01); MS/TP-Geräte haben eigene Listen.
    unique("field_device_name_uq")
      .on(t.controllerId, t.mstpDeviceId, t.plantId, t.systemPart, t.apparatus, t.position)
      .nullsNotDistinct(),
    check("field_device_position_ck", sql`${t.position} between 1 and 99`),
    check("field_device_responsibility_ck", sql`${t.responsibility} in ('P', 'U')`),
    index("field_device_controller_ix").on(t.controllerId),
    tenantPolicy("field_device"),
  ],
).enableRLS();

/**
 * Materialisiertes BACnet-Objekt (AGENTS.md). HW-Punkte als Anzahl pro Typ wie Excel-Spalten AP–AS (PR-20).
 * `controller_id` ist redundant zum Feldgerät, damit Object Name und Instanznummer pro Controller eindeutig sind.
 */
export const bacnetObjects = pgTable(
  "bacnet_object",
  {
    ...tenantColumns(),
    fieldDeviceId: uuid("field_device_id")
      .notNull()
      .references(() => fieldDevices.id, { onDelete: "cascade" }),
    controllerId: uuid("controller_id")
      .notNull()
      .references(() => spsControllers.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 2 }).notNull(),
    address: smallint("address").notNull(),
    objectName: text("object_name").notNull(),
    description: varchar("description", { length: 250 }).notNull(),
    textFix: text("text_fix").notNull().default(""),
    textIndividual: text("text_individual"),
    stateText: text("state_text"),
    notificationClass: smallint("notification_class"),
    alarmDefinition: text("alarm_definition"),
    refObject: text("ref_object"),
    hwDo: smallint("hw_do").notNull().default(0),
    hwAo: smallint("hw_ao").notNull().default(0),
    hwDi: smallint("hw_di").notNull().default(0),
    hwAi: smallint("hw_ai").notNull().default(0),
    gmsVisible: boolean("gms_visible").notNull().default(true),
    bmk: text("bmk"),
    unit: text("unit"),
    remark: text("remark"),
    instanceNumber: integer("instance_number"),
    responsibility: char("responsibility", { length: 1 }).notNull().default("P"),
    origin: varchar("origin", { length: 8 }).notNull().default("template"),
  },
  (t) => [
    unique("bacnet_object_address_uq").on(t.fieldDeviceId, t.type, t.address),
    unique("bacnet_object_name_uq").on(t.controllerId, t.objectName),
    unique("bacnet_object_instance_uq").on(t.controllerId, t.type, t.instanceNumber),
    check(
      "bacnet_object_type_ck",
      sql`${t.type} in ('AI','AO','AV','BI','BO','BV','MI','MO','MV','CA','EE','LP','NC','SC','TL')`,
    ),
    // Zweistellig, bei NC dreistellig = Meldeklasse (Pflichtenheft 3.4).
    check(
      "bacnet_object_address_ck",
      sql`${t.address} between 1 and (case when ${t.type} = 'NC' then 999 else 99 end)`,
    ),
    check(
      "bacnet_object_hw_ck",
      sql`${t.hwDo} >= 0 and ${t.hwAo} >= 0 and ${t.hwDi} >= 0 and ${t.hwAi} >= 0`,
    ),
    check("bacnet_object_responsibility_ck", sql`${t.responsibility} in ('P', 'U')`),
    check("bacnet_object_origin_ck", sql`${t.origin} in ('template', 'custom')`),
    index("bacnet_object_controller_type_ix").on(t.controllerId, t.type),
    index("bacnet_object_field_device_ix").on(t.fieldDeviceId),
    tenantPolicy("bacnet_object"),
  ],
).enableRLS();
