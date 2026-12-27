import type { AcceptanceRecord } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { controllerRevisions } from "./review.ts";
import { spsHandovers } from "./sps-handovers.ts";

/** FA-822. Unveränderliches Journal je SPS. Ein Abnahmenachweis verweist auf genau eine Revision. */
export const acceptanceEntries = pgTable(
  "acceptance_entry",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    handoverId: uuid("handover_id").notNull(),
    revisionNumber: integer("revision_number"),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
    record: jsonb("record").$type<AcceptanceRecord>().notNull(),
  },
  (t) => [
    unique("acceptance_entry_version_uq").on(t.tenantId, t.controllerId, t.version),
    unique("acceptance_entry_revision_uq").on(t.tenantId, t.controllerId, t.revisionNumber),
    foreignKey({
      name: "acceptance_entry_handover_fk",
      columns: [t.tenantId, t.controllerId, t.handoverId],
      foreignColumns: [spsHandovers.tenantId, spsHandovers.controllerId, spsHandovers.id],
    }),
    foreignKey({
      name: "acceptance_entry_revision_fk",
      columns: [t.tenantId, t.controllerId, t.revisionNumber],
      foreignColumns: [
        controllerRevisions.tenantId,
        controllerRevisions.controllerId,
        controllerRevisions.number,
      ],
    }),
    check(
      "acceptance_entry_record_ck",
      sql`${t.version}>0 and jsonb_typeof(${t.record})='object' and jsonb_typeof(${t.record}->'kind') is not distinct from 'string' and ((${t.record}->>'kind' in ('criteria','defect') and ${t.revisionNumber} is null) or (${t.record}->>'kind'='receipt' and ${t.revisionNumber} is not null and (${t.record}->>'revision') is not distinct from ${t.revisionNumber}::text))`,
    ),
    tenantPolicy("acceptance_entry"),
  ],
).enableRLS();
