import { sql } from "drizzle-orm";
import { foreignKey, pgPolicy, text, uuid } from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { tenantColumns, currentTenant } from "./columns.ts";
import { companies } from "./members.ts";
export function companyColumns() {
  return {
    ...tenantColumns(),
    companyId: uuid("company_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
  };
}
export function commercialPolicy(table: string, offer = false) {
  const own = sql`company_id=nullif(current_setting('app.cost_company',true),'')::uuid`;
  const read = offer ? sql`(${own} or current_setting('app.cost_customer',true)='yes')` : own;
  return pgPolicy(table + "_tenant_isolation", {
    as: "permissive",
    for: "all",
    using: sql`tenant_id=${currentTenant} and ${read}`,
    withCheck: sql`tenant_id=${currentTenant} and ${own}`,
  });
}
export function companyKey(table: string, t: { tenantId: AnyPgColumn; companyId: AnyPgColumn }) {
  return foreignKey({
    name: table + "_company_fk",
    columns: [t.tenantId, t.companyId],
    foreignColumns: [companies.tenantId, companies.id],
  });
}
