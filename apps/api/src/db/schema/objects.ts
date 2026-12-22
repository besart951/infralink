import type {
  OverridableField,
  ObjectDesignation,
  B5StateSource,
  BacnetObjectType,
  FieldDeviceSpecification,
  ObjectOrigin,
  PlaceholderValues,
  Responsibility,
} from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  char,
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
import { objectDataTemplates } from "./catalog.ts";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { projectTemplates } from "./project-templates.ts";
import { controllerPlants, mstpDevices, spsControllers } from "./structure.ts";

/**
 * Feldgerät: gehört zu Controller (bzw. MS/TP-Gerät desselben Controllers) und zu einer Anlage, die dieser
 * Controller steuert; erzeugt aus einer Vorlage einer Katalogversion. Die Raum-Nr. gehört zum Feldgerät,
 * nie zum BACnet-Objekt (AGENTS.md).
 */
export const fieldDevices = pgTable(
  "field_device",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    mstpDeviceId: uuid("mstp_device_id"),
    plantId: uuid("plant_id").notNull(),
    systemPart: varchar("system_part", { length: 3 }).notNull(),
    apparatus: varchar("apparatus", { length: 3 }).notNull(),
    position: smallint("position").notNull(),
    roomNumber: text("room_number"),
    /** Nur der nachgewiesene B5-Altbestand ist ungeprüft. Eine leere Nummer bleibt unabhängig davon offen. */
    roomNumberConfirmed: boolean("room_number_confirmed").notNull().default(true),
    textIndividual: text("text_individual"),
    bmk: text("bmk"),
    /** Bezeichnung von Anlageteil und Apparat aus einer importierten B5-Datei, wo sie von B3 abweicht (6.2). */
    systemPartText: text("system_part_text"),
    apparatusText: text("apparatus_text"),
    responsibility: char("responsibility", { length: 1 })
      .$type<Responsibility>()
      .notNull()
      .default("P"),
    catalogVersionId: uuid("catalog_version_id").notNull(),
    templatePattern: varchar("template_pattern", { length: 16 }).notNull(),
    /** Bei Projektvorlagen deren Revision (ADR 0006). */
    templateVersion: integer("template_version").notNull(),
    /** Projektvorlage statt Katalogvorlage (FA-409 bis FA-413); leer = Katalogvorlage. */
    projectTemplateId: uuid("project_template_id"),
    /** Muster der Katalogvorlage für den Fremdschlüssel; leer bei Projektvorlagen, die es im Katalog nicht gibt. */
    catalogTemplatePattern: varchar("catalog_template_pattern", { length: 16 }).generatedAlwaysAs(
      sql`case when project_template_id is null then template_pattern end`,
    ),
    enabledOptionals: text("enabled_optionals")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    placeholderValues: jsonb("placeholder_values")
      .$type<Readonly<Record<string, PlaceholderValues>>>()
      .notNull()
      .default({}),
    specification: jsonb("specification").$type<FieldDeviceSpecification>().notNull().default({}),
    /** Letzte Änderung für Spalten AU/AV im B5-Export; beim Import aus der Datei (FA-106). */
    changedAt: timestamp("changed_at", { withTimezone: true }),
    changedByCode: varchar("changed_by_code", { length: 32 }),
  },
  (t) => [
    unique("field_device_tenant_key").on(t.tenantId, t.id),
    // Ziel für BACnet-Objekte: Objekt und Feldgerät gehören zum selben Controller.
    unique("field_device_controller_key").on(t.tenantId, t.id, t.controllerId),
    // Gleicher Feldgerätename im Controller ist verboten (PR-01); MS/TP-Geräte haben eigene Listen.
    unique("field_device_name_uq")
      .on(
        t.tenantId,
        t.controllerId,
        t.mstpDeviceId,
        t.plantId,
        t.systemPart,
        t.apparatus,
        t.position,
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "field_device_controller_plant_fk",
      columns: [t.tenantId, t.controllerId, t.plantId],
      foreignColumns: [
        controllerPlants.tenantId,
        controllerPlants.controllerId,
        controllerPlants.plantId,
      ],
    }),
    foreignKey({
      name: "field_device_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "field_device_mstp_device_fk",
      columns: [t.tenantId, t.mstpDeviceId, t.controllerId],
      foreignColumns: [mstpDevices.tenantId, mstpDevices.id, mstpDevices.controllerId],
    }).onDelete("cascade"),
    // Die Vorlage existiert in der Katalogversion des Feldgeräts (FA-401); Projektvorlagen prüft der nächste Schlüssel.
    foreignKey({
      name: "field_device_template_fk",
      columns: [t.tenantId, t.catalogVersionId, t.catalogTemplatePattern],
      foreignColumns: [
        objectDataTemplates.tenantId,
        objectDataTemplates.catalogVersionId,
        objectDataTemplates.pattern,
      ],
    }),
    foreignKey({
      name: "field_device_project_template_fk",
      columns: [t.tenantId, t.projectTemplateId],
      foreignColumns: [projectTemplates.tenantId, projectTemplates.id],
    }),
    index("field_device_project_template_ix").on(t.projectTemplateId),
    check("field_device_position_ck", sql`${t.position} between 1 and 99`),
    check("field_device_responsibility_ck", sql`${t.responsibility} in ('P', 'U')`),
    index("field_device_controller_ix").on(t.controllerId),
    index("field_device_plant_ix").on(t.plantId),
    index("field_device_mstp_device_ix").on(t.mstpDeviceId),
    index("field_device_catalog_version_ix").on(t.catalogVersionId),
    tenantPolicy("field_device"),
  ],
).enableRLS();

/**
 * Materialisiertes BACnet-Objekt (AGENTS.md). HW-Punkte als Anzahl pro Typ wie Excel-Spalten AP–AS (PR-20).
 * `controller_id` ist redundant zum Feldgerät und per Fremdschlüssel mit ihm gekoppelt, damit die Instanznummer
 * pro Controller und Objekttyp eindeutig ist. PR-01 gilt für die Object Names im gesamten Mandanten.
 */
export const bacnetObjects = pgTable(
  "bacnet_object",
  {
    ...tenantColumns(),
    fieldDeviceId: uuid("field_device_id").notNull(),
    controllerId: uuid("controller_id").notNull(),
    type: varchar("type", { length: 2 }).$type<BacnetObjectType>().notNull(),
    address: smallint("address").notNull(),
    objectName: text("object_name").notNull(),
    description: varchar("description", { length: 250 }).notNull(),
    stateSource: jsonb("b5_state_source").$type<B5StateSource>(),
    designation: jsonb("designation").$type<ObjectDesignation>(),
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
    /** Grösse des Objekts, z. B. «KVS 50» (B5 Spalte BA auf der Objektzeile, Pflichtenheft 3.2). */
    size: text("size"),
    instanceNumber: integer("instance_number"),
    responsibility: char("responsibility", { length: 1 })
      .$type<Responsibility>()
      .notNull()
      .default("P"),
    origin: varchar("origin", { length: 8 }).$type<ObjectOrigin>().notNull().default("template"),
    /** Felder, die von der Vorlage abweichen; beim Speichern berechnet, damit der Filter «Abweichung» in SQL läuft. */
    overrides: text("overrides")
      .array()
      .$type<Array<OverridableField>>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Letzte Änderung für Spalten AU/AV im B5-Export; beim Import aus der Datei (FA-106). */
    changedAt: timestamp("changed_at", { withTimezone: true }),
    changedByCode: varchar("changed_by_code", { length: 32 }),
  },
  (t) => [
    unique("bacnet_object_tenant_key").on(t.tenantId, t.id),
    unique("bacnet_object_address_uq").on(t.tenantId, t.fieldDeviceId, t.type, t.address),
    // PR-01 · KBOB 5.3.3 über alle Controller des Mandanten.
    unique("bacnet_object_name_uq").on(t.tenantId, t.objectName),
    unique("bacnet_object_instance_uq").on(t.tenantId, t.controllerId, t.type, t.instanceNumber),
    foreignKey({
      name: "bacnet_object_field_device_fk",
      columns: [t.tenantId, t.fieldDeviceId, t.controllerId],
      foreignColumns: [fieldDevices.tenantId, fieldDevices.id, fieldDevices.controllerId],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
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
    check("bacnet_object_description_ck", sql`${t.description} !~ '[\\r\\n]'`),
    check("bacnet_object_responsibility_ck", sql`${t.responsibility} in ('P', 'U')`),
    check("bacnet_object_origin_ck", sql`${t.origin} in ('template', 'custom')`),
    index("bacnet_object_controller_type_ix").on(t.controllerId, t.type),
    index("bacnet_object_field_device_ix").on(t.fieldDeviceId),
    tenantPolicy("bacnet_object"),
  ],
).enableRLS();
