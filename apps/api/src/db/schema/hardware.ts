import type { IoModule, IoNeed } from "@infralink/domain";
import { check, foreignKey, jsonb, pgTable, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { spsControllers } from "./structure.ts";

/** FA-816 · Ein Stand umfasst alle Module des Controllers und den bei der Zuweisung gültigen Bedarf. */
export const hardwarePlans = pgTable(
  "hardware_plan",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    modules: jsonb("modules").$type<ReadonlyArray<IoModule>>().notNull(),
    needs: jsonb("needs").$type<ReadonlyArray<IoNeed>>().notNull(),
    createdBy: uuid("created_by").notNull(),
  },
  (t) => [
    unique("hardware_plan_version_uq").on(t.tenantId, t.controllerId, t.version),
    foreignKey({
      name: "hardware_plan_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),
    check("hardware_plan_version_ck", sql`${t.version}>0`),
    tenantPolicy("hardware_plan"),
  ],
).enableRLS();
