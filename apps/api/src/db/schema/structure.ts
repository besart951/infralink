import type { ControllerStatus, NumberStatus, RoomKind } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { tenants } from "./tenancy.ts";

/** Gebäudegruppe 001–999 (Pflichtenheft 3.1). */
export const buildingGroups = pgTable(
  "building_group",
  {
    ...tenantColumns(),
    number: smallint("number").notNull(),
    name: text("name").notNull(),
    sector: text("sector"),
  },
  (t) => [
    unique("building_group_tenant_key").on(t.tenantId, t.id),
    unique("building_group_number_uq").on(t.tenantId, t.number),
    check("building_group_number_ck", sql`${t.number} between 1 and 999`),
    tenantPolicy("building_group"),
  ],
).enableRLS();

/** IWS-Code A–Z + 001–999, n:m zur Gebäudegruppe (FA-201). */
export const iwsCodes = pgTable(
  "iws_code",
  {
    ...tenantColumns(),
    letter: char("letter", { length: 1 }).notNull(),
    number: smallint("number").notNull(),
  },
  (t) => [
    unique("iws_code_tenant_key").on(t.tenantId, t.id),
    unique("iws_code_uq").on(t.tenantId, t.letter, t.number),
    check("iws_code_ck", sql`${t.letter} ~ '^[A-Z]$' and ${t.number} between 1 and 999`),
    tenantPolicy("iws_code"),
  ],
).enableRLS();

export const buildingGroupIwsCodes = pgTable(
  "building_group_iws_code",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    buildingGroupId: uuid("building_group_id").notNull(),
    iwsCodeId: uuid("iws_code_id").notNull(),
  },
  (t) => [
    primaryKey({
      name: "building_group_iws_code_pk",
      columns: [t.tenantId, t.buildingGroupId, t.iwsCodeId],
    }),
    foreignKey({
      name: "bg_iws_building_group_fk",
      columns: [t.tenantId, t.buildingGroupId],
      foreignColumns: [buildingGroups.tenantId, buildingGroups.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "bg_iws_iws_code_fk",
      columns: [t.tenantId, t.iwsCodeId],
      foreignColumns: [iwsCodes.tenantId, iwsCodes.id],
    }).onDelete("cascade"),
    index("bg_iws_iws_code_ix").on(t.iwsCodeId),
    tenantPolicy("building_group_iws_code"),
  ],
).enableRLS();

/** Schaltschrank, z. B. 228 1111 00 oder Medienschrank 228 6500.01 (Pflichtenheft 3.3). */
export const controlCabinets = pgTable(
  "control_cabinet",
  {
    ...tenantColumns(),
    buildingGroupId: uuid("building_group_id").notNull(),
    firstPlant: smallint("first_plant").notNull(),
    suffix: smallint("suffix").notNull().default(0),
    name: varchar("name", { length: 40 }).notNull(),
    roomNumber: text("room_number"),
    iwsCodeId: uuid("iws_code_id"),
    numberStatus: varchar("number_status", { length: 16 })
      .$type<NumberStatus>()
      .notNull()
      .default("provisional"),
    /** Lokale Notiz in InfraLink (Kapitel 6.1). */
    remark: text("remark"),
    /** Bemerkung aus der Anlagedatenbank; der Import ändert nur diese, nie `remark` (Pflichtenheft 6.1). */
    importRemark: text("import_remark"),
    /** Befund aus dem Import; fehlerhafte Datensätze werden markiert übernommen, nicht verworfen. */
    importIssue: text("import_issue"),
  },
  (t) => [
    unique("control_cabinet_tenant_key").on(t.tenantId, t.id),
    // Ziel für Anlagen: Anlage und Schaltschrank liegen in derselben Gebäudegruppe.
    unique("control_cabinet_group_key").on(t.tenantId, t.id, t.buildingGroupId),
    unique("control_cabinet_number_uq").on(t.tenantId, t.buildingGroupId, t.firstPlant, t.suffix),
    foreignKey({
      name: "control_cabinet_building_group_fk",
      columns: [t.tenantId, t.buildingGroupId],
      foreignColumns: [buildingGroups.tenantId, buildingGroups.id],
    }),
    // Der IWS-Code des Schranks gehört zu seiner Gebäudegruppe (FA-201).
    foreignKey({
      name: "control_cabinet_iws_code_fk",
      columns: [t.tenantId, t.buildingGroupId, t.iwsCodeId],
      foreignColumns: [
        buildingGroupIwsCodes.tenantId,
        buildingGroupIwsCodes.buildingGroupId,
        buildingGroupIwsCodes.iwsCodeId,
      ],
    }),
    // 0: Schrank «xxx 0000 00» für Anlagen ohne Elektroschema im Archiv FZAG (Nummerierungskatalog 3.1).
    check(
      "control_cabinet_first_plant_ck",
      sql`${t.firstPlant} between 1000 and 9999 or ${t.firstPlant} = 0`,
    ),
    check("control_cabinet_suffix_ck", sql`${t.suffix} between 0 and 99`),
    check("control_cabinet_status_ck", sql`${t.numberStatus} in ('provisional', 'confirmed')`),
    check("control_cabinet_name_ck", sql`${t.name} !~ '[\\r\\n]'`),
    index("control_cabinet_building_group_ix").on(t.buildingGroupId),
    index("control_cabinet_iws_code_ix").on(t.iwsCodeId),
    tenantPolicy("control_cabinet"),
  ],
).enableRLS();

/** Anlage, z. B. 228 2111: Gebäudegruppe + Anlageart + Laufnummer (PR-08). */
export const plants = pgTable(
  "plant",
  {
    ...tenantColumns(),
    buildingGroupId: uuid("building_group_id").notNull(),
    controlCabinetId: uuid("control_cabinet_id").notNull(),
    code: smallint("code").notNull(),
    /** FA-202 · Die Herkunft bleibt unabhängig von der Bestätigung der Nummer (FA-204). */
    fromPlantDatabase: boolean("from_plant_database").notNull().default(false),
    name: varchar("name", { length: 40 }).notNull(),
    roomNumber: text("room_number"),
    numberStatus: varchar("number_status", { length: 16 })
      .$type<NumberStatus>()
      .notNull()
      .default("provisional"),
    /** Lokale Notiz in InfraLink (Kapitel 6.1). */
    remark: text("remark"),
    /** Bemerkung aus der Anlagedatenbank; der Import ändert nur diese, nie `remark` (Pflichtenheft 6.1). */
    importRemark: text("import_remark"),
    /** Befund aus dem Import; fehlerhafte Datensätze werden markiert übernommen, nicht verworfen. */
    importIssue: text("import_issue"),
  },
  (t) => [
    unique("plant_tenant_key").on(t.tenantId, t.id),
    unique("plant_cabinet_key").on(t.tenantId, t.id, t.controlCabinetId),
    // Eindeutig pro Gebäudegruppe; nur 6500 (Medienschränke) gibt es einmal pro Schrank (Nummerierungskatalog 4).
    uniqueIndex("plant_code_uq")
      .on(t.tenantId, t.buildingGroupId, t.code)
      .where(sql`${t.code} <> 6500`),
    uniqueIndex("plant_media_code_uq")
      .on(t.tenantId, t.controlCabinetId, t.code)
      .where(sql`${t.code} = 6500`),
    foreignKey({
      name: "plant_control_cabinet_fk",
      columns: [t.tenantId, t.controlCabinetId, t.buildingGroupId],
      foreignColumns: [
        controlCabinets.tenantId,
        controlCabinets.id,
        controlCabinets.buildingGroupId,
      ],
    }),
    check("plant_code_ck", sql`${t.code} between 1000 and 9999`),
    check("plant_status_ck", sql`${t.numberStatus} in ('provisional', 'confirmed')`),
    check("plant_name_ck", sql`${t.name} !~ '[\\r\\n]'`),
    index("plant_control_cabinet_ix").on(t.controlCabinetId),
    index("plant_building_group_ix").on(t.buildingGroupId),
    tenantPolicy("plant"),
  ],
).enableRLS();

/** Raum oder Zone pro Anlage, z. B. R03 = Raum 1-146 (FA-210). */
export const rooms = pgTable(
  "room",
  {
    ...tenantColumns(),
    plantId: uuid("plant_id").notNull(),
    kind: char("kind", { length: 1 }).$type<RoomKind>().notNull(),
    index: smallint("index").notNull(),
    roomNumber: text("room_number").notNull(),
    /** B5-Vorschläge bleiben bis zur ausdrücklichen Bestätigung offen (FA-210). */
    numberConfirmed: boolean("number_confirmed").notNull().default(true),
    name: text("name").notNull(),
  },
  (t) => [
    unique("room_uq").on(t.tenantId, t.plantId, t.kind, t.index),
    foreignKey({
      name: "room_plant_fk",
      columns: [t.tenantId, t.plantId],
      foreignColumns: [plants.tenantId, plants.id],
    }).onDelete("cascade"),
    check("room_ck", sql`${t.kind} in ('R', 'Z') and ${t.index} between 1 and 99`),
    tenantPolicy("room"),
  ],
).enableRLS();

/** SPS-Controller; existiert nur in einem Schaltschrank (PR-21). */
export const spsControllers = pgTable(
  "sps_controller",
  {
    ...tenantColumns(),
    controlCabinetId: uuid("control_cabinet_id").notNull(),
    letter: char("letter", { length: 1 }).notNull(),
    deviceInstance: integer("device_instance").notNull(),
    description: text("description").notNull().default(""),
    location: text("location").notNull().default(""),
    ipAddress: text("ip_address").notNull().default(""),
    subnetMask: text("subnet_mask").notNull().default(""),
    gateway: text("gateway").notNull().default(""),
    vlan: text("vlan"),
    status: varchar("status", { length: 24 }).$type<ControllerStatus>().notNull().default("draft"),
  },
  (t) => [
    unique("sps_controller_tenant_key").on(t.tenantId, t.id),
    unique("sps_controller_cabinet_key").on(t.tenantId, t.id, t.controlCabinetId),
    unique("sps_controller_letter_uq").on(t.tenantId, t.controlCabinetId, t.letter),
    unique("sps_controller_instance_uq").on(t.tenantId, t.deviceInstance),
    foreignKey({
      name: "sps_controller_control_cabinet_fk",
      columns: [t.tenantId, t.controlCabinetId],
      foreignColumns: [controlCabinets.tenantId, controlCabinets.id],
    }),
    check("sps_controller_letter_ck", sql`${t.letter} ~ '^[A-Z]$'`),
    check("sps_controller_instance_ck", sql`${t.deviceInstance} between 0 and 4194302`),
    check(
      "sps_controller_status_ck",
      sql`${t.status} in ('draft', 'review-phase-3', 'released-phase-3', 'execution-phase-5', 'review-phase-5', 'accepted')`,
    ),
    index("sps_controller_control_cabinet_ix").on(t.controlCabinetId),
    tenantPolicy("sps_controller"),
  ],
).enableRLS();

/**
 * Ein Controller steuert n Anlagen seines eigenen Schaltschranks (FA-208, geklärt 2026-12-08).
 * Feldgeräte gibt es nur für gesteuerte Anlagen.
 */
export const controllerPlants = pgTable(
  "controller_plant",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    controllerId: uuid("controller_id").notNull(),
    plantId: uuid("plant_id").notNull(),
    controlCabinetId: uuid("control_cabinet_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "controller_plant_pk", columns: [t.tenantId, t.controllerId, t.plantId] }),
    foreignKey({
      name: "controller_plant_controller_fk",
      columns: [t.tenantId, t.controllerId, t.controlCabinetId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id, spsControllers.controlCabinetId],
    }).onDelete("cascade"),
    foreignKey({
      name: "controller_plant_plant_fk",
      columns: [t.tenantId, t.plantId, t.controlCabinetId],
      foreignColumns: [plants.tenantId, plants.id, plants.controlCabinetId],
    }).onDelete("cascade"),
    index("controller_plant_plant_ix").on(t.plantId),
    tenantPolicy("controller_plant"),
  ],
).enableRLS();

/**
 * MS/TP-Gerät unter einem Controller mit eigener Objektliste (FA-209). Der 2. Buchstabe des GA-Geräts ist
 * B–Z; «A» steht für «ohne MS/TP-Gerät» (Pflichtenheft 3.3).
 */
export const mstpDevices = pgTable(
  "mstp_device",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    letter: char("letter", { length: 1 }).notNull(),
    deviceTypeLetter: char("device_type_letter", { length: 1 }).notNull().default("A"),
    name: text("name").notNull(),
  },
  (t) => [
    unique("mstp_device_tenant_key").on(t.tenantId, t.id),
    unique("mstp_device_controller_key").on(t.tenantId, t.id, t.controllerId),
    unique("mstp_device_uq").on(t.tenantId, t.controllerId, t.letter, t.deviceTypeLetter),
    foreignKey({
      name: "mstp_device_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }).onDelete("cascade"),
    check("mstp_device_ck", sql`${t.letter} ~ '^[B-Z]$' and ${t.deviceTypeLetter} ~ '^[A-Z]$'`),
    tenantPolicy("mstp_device"),
  ],
).enableRLS();
