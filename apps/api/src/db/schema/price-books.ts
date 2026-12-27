import type { PriceBook } from "@infralink/domain";
import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, unique } from "drizzle-orm/pg-core";
import { companyColumns, companyKey, commercialPolicy } from "./cost-scope.ts";
export const priceBooks = pgTable(
  "price_book",
  {
    ...companyColumns(),
    definition: jsonb("definition").$type<PriceBook>().notNull(),
  },
  (t) => [
    companyKey("price_book", t),
    unique("price_book_version_uq").on(t.tenantId, t.companyId, t.version),
    unique("price_book_owner_uq").on(t.tenantId, t.companyId, t.id),
    check("price_book_version_ck", sql`${t.version}>0`),
    commercialPolicy("price_book"),
  ],
).enableRLS();
