import type { B5Reference } from "@infralink/domain";
import { foreignKey, jsonb, pgTable, unique, uuid, text } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { spsControllers } from "./structure.ts";

/** Unveränderliche Herkunft eines importierten Controllerblatts (ADR 0008). */
export const b5References = pgTable(
  "b5_reference",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    gaDevice: text("ga_device").notNull(),
    source: jsonb("source").$type<B5Reference>().notNull(),
  },
  (t) => [
    unique("b5_reference_sheet_uq").on(t.tenantId, t.controllerId, t.gaDevice),
    foreignKey({
      name: "b5_reference_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }).onDelete("cascade"),
    tenantPolicy("b5_reference"),
  ],
).enableRLS();
