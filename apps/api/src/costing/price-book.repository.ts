import { and, desc, eq, sql } from "drizzle-orm";
import { priceBooks } from "../db/schema/index.ts";
import type { TenantTx } from "../db/database.ts";
import { commercialEvent, expectedPreviousVersion } from "./commercial.repository.ts";
import type { CostScope } from "./commercial.repository.ts";
import type { PublishPrices } from "./costing.schemas.ts";
function own(k: CostScope) {
  return and(eq(priceBooks.tenantId, k.tenantId), eq(priceBooks.companyId, k.companyId));
}
function book(row: typeof priceBooks.$inferSelect) {
  return {
    id: row.id,
    by: row.createdByName,
    version: row.version,
    at: row.createdAt.toISOString(),
    definition: row.definition,
  };
}
export class PriceBookRepository {
  async latest(tx: TenantTx, key: CostScope) {
    const [row] = await tx
      .select({ version: priceBooks.version, definition: priceBooks.definition })
      .from(priceBooks)
      .where(own(key))
      .orderBy(desc(priceBooks.version))
      .limit(1);
    return row;
  }
  history(tx: TenantTx, key: CostScope) {
    return tx
      .select({
        id: priceBooks.id,
        version: priceBooks.version,
        name: sql<string>`${priceBooks.definition}->>'name'`,
        validFrom: sql<string>`${priceBooks.definition}->>'validFrom'`,
        validUntil: sql<string>`${priceBooks.definition}->>'validUntil'`,
      })
      .from(priceBooks)
      .where(own(key))
      .orderBy(desc(priceBooks.version));
  }
  async read(tx: TenantTx, key: CostScope, id: string) {
    const [row] = await tx
      .select()
      .from(priceBooks)
      .where(and(own(key), eq(priceBooks.id, id)));
    return row ? book(row) : null;
  }
  async append(tx: TenantTx, key: CostScope, createdBy: string, by: string, body: PublishPrices) {
    const { tenantId, companyId } = key;
    const [last] = await tx
      .select({ version: priceBooks.version })
      .from(priceBooks)
      .where(own(key))
      .orderBy(desc(priceBooks.version))
      .limit(1);
    if (!expectedPreviousVersion(last, body.version)) {
      return null;
    }
    const [row] = await tx
      .insert(priceBooks)
      .values({
        tenantId,
        companyId,
        createdBy,
        createdByName: by,
        definition: body.definition,
        version: body.version + 1,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      return null;
    }
    await commercialEvent(tx, key, "price_book");
    return book(row);
  }
}
