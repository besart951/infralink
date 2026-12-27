import type { PublicOffer } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { companyColumns, companyKey, commercialPolicy } from "./cost-scope.ts";
import { costEstimates } from "./cost-estimates.ts";
export const customerOffers = pgTable(
  "customer_offer",
  {
    ...companyColumns(),
    projectId: uuid("project_id").notNull(),
    estimateId: uuid("estimate_id").notNull(),
    title: text("title").notNull(),
    projectName: text("project_name").notNull(),
    companyName: text("company_name").notNull(),
    document: jsonb("document").$type<PublicOffer>().notNull(),
    supplement: jsonb("supplement").$type<{
      version: number;
      title: string;
      total: number;
      difference: number;
    }>(),
  },
  (t) => [
    companyKey("customer_offer", t),
    foreignKey({
      name: "offer_source_fk",
      columns: [t.tenantId, t.companyId, t.projectId, t.estimateId],
      foreignColumns: [
        costEstimates.tenantId,
        costEstimates.companyId,
        costEstimates.projectId,
        costEstimates.id,
      ],
    }),
    unique("customer_offer_version_uq").on(t.tenantId, t.companyId, t.projectId, t.version),
    check("customer_offer_version_ck", sql`${t.version}>0`),
    commercialPolicy("customer_offer", true),
  ],
).enableRLS();
