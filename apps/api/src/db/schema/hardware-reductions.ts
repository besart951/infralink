import { foreignKey, index, pgTable, smallint, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { hardwarePlans } from "./hardware.ts";

/** FA-816 · Entfallene Einzelpunkte je Planstand, auch nach späterer Mengenerhöhung. */
export const hardwareReductions = pgTable(
  "hardware_reduction",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    objectId: uuid("object_id").notNull(),
    doCount: smallint("do_count").notNull(),
    aoCount: smallint("ao_count").notNull(),
    diCount: smallint("di_count").notNull(),
    aiCount: smallint("ai_count").notNull(),
  },
  (t) => [
    foreignKey({
      name: "hardware_reduction_plan_fk",
      columns: [t.tenantId, t.controllerId, t.version],
      foreignColumns: [hardwarePlans.tenantId, hardwarePlans.controllerId, hardwarePlans.version],
    }),
    index("hardware_reduction_plan_ix").on(t.tenantId, t.controllerId, t.version),
    tenantPolicy("hardware_reduction"),
  ],
).enableRLS();
