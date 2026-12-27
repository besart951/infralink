import type { CostInput, CostResult, CostCounts } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, foreignKey, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { companyColumns, companyKey, commercialPolicy } from "./cost-scope.ts";
import { projects } from "./projects.ts";
import { priceBooks } from "./price-books.ts";
import { materialReports } from "./material-reports.ts";
export const costEstimates = pgTable(
  "cost_estimate",
  {
    ...companyColumns(),
    projectId: uuid("project_id").notNull(),
    projectName: text("project_name").notNull(),
    name: text("name").notNull(),
    priceBookId: uuid("price_book_id"),
    materialReportId: uuid("material_report_id"),
    input: jsonb("input").$type<CostInput>().notNull(),
    counts: jsonb("counts").$type<CostCounts>().notNull(),
    result: jsonb("result").$type<CostResult>().notNull(),
  },
  (t) => [
    companyKey("cost_estimate", t),
    foreignKey({
      name: "cost_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }),
    foreignKey({
      name: "cost_price_fk",
      columns: [t.tenantId, t.companyId, t.priceBookId],
      foreignColumns: [priceBooks.tenantId, priceBooks.companyId, priceBooks.id],
    }),
    foreignKey({
      name: "cost_material_fk",
      columns: [t.tenantId, t.projectId, t.materialReportId],
      foreignColumns: [materialReports.tenantId, materialReports.projectId, materialReports.id],
    }),
    unique("cost_estimate_version_uq").on(t.tenantId, t.companyId, t.projectId, t.version),
    unique("cost_estimate_owner_uq").on(t.tenantId, t.companyId, t.projectId, t.id),
    check("cost_estimate_version_ck", sql`${t.version}>0`),
    commercialPolicy("cost_estimate"),
  ],
).enableRLS();
