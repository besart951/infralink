import type { FunctionDefinition } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";

/** FA-817 · Freigegebene mandantenweite Fassungen. */
export const functionBlocks = pgTable(
  "function_block",
  {
    ...tenantColumns(),
    familyId: uuid("family_id").defaultRandom().notNull(),
    definition: jsonb("definition").$type<FunctionDefinition>().notNull(),
    approvedBy: uuid("approved_by").notNull(),
  },
  (t) => [
    unique("function_block_family_uq").on(t.tenantId, t.familyId, t.version),
    uniqueIndex("function_block_name_uq")
      .on(t.tenantId, sql`lower(trim(${t.definition}->>'name'))`)
      .where(sql`${t.version}=1`),
    check("function_block_version_ck", sql`${t.version}>0`),
    tenantPolicy("function_block"),
  ],
).enableRLS();
