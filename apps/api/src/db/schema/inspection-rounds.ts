import type { InspectionAnswer } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, unique, uuid, text } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { spsHandovers } from "./sps-handovers.ts";

/** FA-821 · Nur ergänzen. Eine Version enthält alle gemeinsam vorgenommenen Prüfungen und Nachprüfungen. */
export const inspectionRounds = pgTable(
  "inspection_round",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    handoverId: uuid("handover_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
    answers: jsonb("answers").$type<Array<InspectionAnswer>>().notNull(),
  },
  (t) => [
    unique("inspection_round_tenant_uq").on(t.tenantId, t.id),
    unique("inspection_round_version_uq").on(t.tenantId, t.controllerId, t.handoverId, t.version),
    foreignKey({
      name: "inspection_round_source_fk",
      columns: [t.tenantId, t.controllerId, t.handoverId],
      foreignColumns: [spsHandovers.tenantId, spsHandovers.controllerId, spsHandovers.id],
    }),
    check(
      "inspection_round_items_ck",
      sql`${t.version}>0 and jsonb_typeof(${t.answers})='array' and jsonb_array_length(${t.answers}) between 1 and 30`,
    ),
    tenantPolicy("inspection_round"),
  ],
).enableRLS();
