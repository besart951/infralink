import type { ComparisonMode, GmsSummary } from "@infralink/domain";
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
import { edeApprovals } from "./ede.ts";

/** FA-825 · Unveränderliches Ergebnis. Keine GMS-Datei und keine Ist-Zeilen. */
export const edeComparisons = pgTable(
  "ede_comparison",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    deliveryVersion: integer("delivery_version").notNull(),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
    mode: text("mode").$type<ComparisonMode>().notNull(),
    reference: text("reference").notNull(),
    checksum: text("checksum").notNull(),
    extractChecksum: text("extract_checksum").notNull(),
    summary: jsonb("summary").$type<GmsSummary>().notNull(),
  },
  (t) => [
    unique("ede_comparison_no_uq").on(t.tenantId, t.controllerId, t.deliveryVersion, t.version),
    foreignKey({
      name: "ede_comparison_approval_fk",
      columns: [t.tenantId, t.controllerId, t.deliveryVersion],
      foreignColumns: [edeApprovals.tenantId, edeApprovals.controllerId, edeApprovals.version],
    }),
    check(
      "ede_comparison_valid_ck",
      sql`${t.version}>0 and ${t.mode} in ('local','integrator') and length(btrim(${t.reference})) between 3 and 120 and ${t.checksum} ~ '^[0-9a-f]{64}$' and ${t.extractChecksum} ~ '^[0-9a-f]{64}$' and jsonb_typeof(${t.summary})='object' and jsonb_typeof(${t.summary}->'ok')='boolean'`,
    ),
    tenantPolicy("ede_comparison"),
  ],
).enableRLS();
