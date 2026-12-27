import type { ArticleDefinition } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";

/** FA-819 · Katalogfreigabe einer konkreten Artikeldefinition. */
export const articles = pgTable(
  "article",
  {
    ...tenantColumns(),
    familyId: uuid("family_id").defaultRandom().notNull(),
    definition: jsonb("definition").$type<ArticleDefinition>().notNull(),
    approvedBy: uuid("approved_by").notNull(),
  },
  (t) => [
    unique("article_family_uq").on(t.tenantId, t.familyId, t.version),
    uniqueIndex("article_name_uq")
      .on(
        t.tenantId,
        sql`lower(trim(${t.definition}->>'manufacturer'))`,
        sql`lower(trim(${t.definition}->>'number'))`,
      )
      .where(sql`${t.version}=1`),
    check("article_version_ck", sql`${t.version}>0`),
    tenantPolicy("article"),
  ],
).enableRLS();
