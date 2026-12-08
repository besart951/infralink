import { sql } from "drizzle-orm";
import {
  char,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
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
      .references(() => tenants.id, { onDelete: "cascade" }),
    buildingGroupId: uuid("building_group_id")
      .notNull()
      .references(() => buildingGroups.id, { onDelete: "cascade" }),
    iwsCodeId: uuid("iws_code_id")
      .notNull()
      .references(() => iwsCodes.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.buildingGroupId, t.iwsCodeId] }),
    tenantPolicy("building_group_iws_code"),
  ],
).enableRLS();

/** Schaltschrank, z. B. 228 1111 00 oder Medienschrank 228 6500.01 (Pflichtenheft 3.3). */
export const controlCabinets = pgTable(
  "control_cabinet",
  {
    ...tenantColumns(),
    buildingGroupId: uuid("building_group_id")
      .notNull()
      .references(() => buildingGroups.id),
    firstPlant: smallint("first_plant").notNull(),
    suffix: smallint("suffix").notNull().default(0),
    name: varchar("name", { length: 40 }).notNull(),
    roomNumber: text("room_number"),
    iwsCodeId: uuid("iws_code_id").references(() => iwsCodes.id),
    numberStatus: varchar("number_status", { length: 16 }).notNull().default("provisional"),
  },
  (t) => [
    unique("control_cabinet_number_uq").on(t.tenantId, t.buildingGroupId, t.firstPlant, t.suffix),
    check("control_cabinet_suffix_ck", sql`${t.suffix} between 0 and 99`),
    check("control_cabinet_status_ck", sql`${t.numberStatus} in ('provisional', 'confirmed')`),
    tenantPolicy("control_cabinet"),
  ],
).enableRLS();

/** Anlage, z. B. 228 2111: Gebäudegruppe + Anlageart + Laufnummer (PR-08). */
export const plants = pgTable(
  "plant",
  {
    ...tenantColumns(),
    buildingGroupId: uuid("building_group_id")
      .notNull()
      .references(() => buildingGroups.id),
    controlCabinetId: uuid("control_cabinet_id")
      .notNull()
      .references(() => controlCabinets.id),
    code: smallint("code").notNull(),
    name: varchar("name", { length: 40 }).notNull(),
    roomNumber: text("room_number"),
    numberStatus: varchar("number_status", { length: 16 }).notNull().default("provisional"),
  },
  (t) => [
    unique("plant_code_uq").on(t.tenantId, t.buildingGroupId, t.code),
    check("plant_code_ck", sql`${t.code} between 1000 and 9999`),
    check("plant_status_ck", sql`${t.numberStatus} in ('provisional', 'confirmed')`),
    index("plant_cabinet_ix").on(t.controlCabinetId),
    tenantPolicy("plant"),
  ],
).enableRLS();

/** Raum oder Zone pro Anlage, z. B. R03 = Raum 1-146 (FA-210). */
export const rooms = pgTable(
  "room",
  {
    ...tenantColumns(),
    plantId: uuid("plant_id")
      .notNull()
      .references(() => plants.id, { onDelete: "cascade" }),
    kind: char("kind", { length: 1 }).notNull(),
    index: smallint("index").notNull(),
    roomNumber: text("room_number").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    unique("room_uq").on(t.plantId, t.kind, t.index),
    check("room_ck", sql`${t.kind} in ('R', 'Z') and ${t.index} between 1 and 99`),
    tenantPolicy("room"),
  ],
).enableRLS();

/** SPS-Controller; existiert nur in einem Schaltschrank (PR-21). */
export const spsControllers = pgTable(
  "sps_controller",
  {
    ...tenantColumns(),
    controlCabinetId: uuid("control_cabinet_id")
      .notNull()
      .references(() => controlCabinets.id),
    letter: char("letter", { length: 1 }).notNull(),
    deviceInstance: integer("device_instance").notNull(),
    description: text("description").notNull().default(""),
    location: text("location").notNull().default(""),
    ipAddress: text("ip_address").notNull().default(""),
    subnetMask: text("subnet_mask").notNull().default(""),
    gateway: text("gateway").notNull().default(""),
    vlan: text("vlan"),
    status: varchar("status", { length: 24 }).notNull().default("draft"),
  },
  (t) => [
    unique("sps_controller_letter_uq").on(t.controlCabinetId, t.letter),
    unique("sps_controller_instance_uq").on(t.tenantId, t.deviceInstance),
    check("sps_controller_letter_ck", sql`${t.letter} ~ '^[A-Z]$'`),
    check("sps_controller_instance_ck", sql`${t.deviceInstance} between 0 and 4194302`),
    check(
      "sps_controller_status_ck",
      sql`${t.status} in ('draft', 'review-phase-3', 'released-phase-3', 'execution-phase-5', 'review-phase-5', 'accepted')`,
    ),
    tenantPolicy("sps_controller"),
  ],
).enableRLS();

/** Ein Controller steuert n Anlagen (FA-208). */
export const controllerPlants = pgTable(
  "controller_plant",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    controllerId: uuid("controller_id")
      .notNull()
      .references(() => spsControllers.id, { onDelete: "cascade" }),
    plantId: uuid("plant_id")
      .notNull()
      .references(() => plants.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.controllerId, t.plantId] }), tenantPolicy("controller_plant")],
).enableRLS();

/** MS/TP-Gerät unter einem Controller mit eigener Objektliste (FA-209). */
export const mstpDevices = pgTable(
  "mstp_device",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id")
      .notNull()
      .references(() => spsControllers.id, { onDelete: "cascade" }),
    letter: char("letter", { length: 1 }).notNull(),
    deviceTypeLetter: char("device_type_letter", { length: 1 }).notNull().default("A"),
    name: text("name").notNull(),
  },
  (t) => [
    unique("mstp_device_uq").on(t.controllerId, t.letter, t.deviceTypeLetter),
    check("mstp_device_ck", sql`${t.letter} ~ '^[A-Z]$' and ${t.deviceTypeLetter} ~ '^[A-Z]$'`),
    tenantPolicy("mstp_device"),
  ],
).enableRLS();
