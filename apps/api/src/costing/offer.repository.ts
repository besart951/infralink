import { and, desc, eq, sql } from "drizzle-orm";
import { customerOffers } from "../db/schema/index.ts";
import type { TenantTx } from "../db/database.ts";
import type { PublicOffer } from "@infralink/domain";
import { commercialEvent, expectedPreviousVersion } from "./commercial.repository.ts";
import type { CostScope } from "./commercial.repository.ts";
import type { ReleaseOffer } from "./costing.schemas.ts";
function visible(k: CostScope) {
  return and(
    eq(customerOffers.tenantId, k.tenantId),
    eq(customerOffers.projectId, k.projectId),
    k.customer ? undefined : eq(customerOffers.companyId, k.companyId),
  );
}
// FA-820 · Geschlossene Liste öffentlicher Felder. Weder ID der Kalkulation noch Urheber übertragen.
const fields = {
  id: customerOffers.id,
  title: customerOffers.title,
  version: customerOffers.version,
  projectName: customerOffers.projectName,
  companyName: customerOffers.companyName,
  at: customerOffers.createdAt,
  supplement: customerOffers.supplement,
};
export class OfferRepository {
  releases(tx: TenantTx, key: CostScope) {
    return tx
      .select({
        offerId: customerOffers.id,
        estimateId: customerOffers.estimateId,
        by: customerOffers.createdByName,
      })
      .from(customerOffers)
      .where(
        and(
          eq(customerOffers.tenantId, key.tenantId),
          eq(customerOffers.companyId, key.companyId),
          eq(customerOffers.projectId, key.projectId),
        ),
      )
      .orderBy(desc(customerOffers.version));
  }
  async history(tx: TenantTx, key: CostScope) {
    const rows = await tx
      .select({
        ...fields,
        total: sql<string>`${customerOffers.document}->>'total'`,
        detail: sql<PublicOffer["detail"]>`${customerOffers.document}->>'detail'`,
      })
      .from(customerOffers)
      .where(visible(key))
      .orderBy(desc(customerOffers.createdAt), desc(customerOffers.version));
    return rows.map((r) => ({ ...r, at: r.at.toISOString(), total: Number(r.total) }));
  }
  async read(tx: TenantTx, key: CostScope, id: string) {
    const [row] = await tx
      .select({ ...fields, document: customerOffers.document })
      .from(customerOffers)
      .where(and(visible(key), eq(customerOffers.id, id)));
    return row ? { ...row, at: row.at.toISOString() } : null;
  }
  async append(
    tx: TenantTx,
    key: CostScope,
    createdBy: string,
    by: string,
    companyName: string,
    projectName: string,
    body: ReleaseOffer,
    document: PublicOffer,
    supplement: typeof customerOffers.$inferSelect.supplement,
  ) {
    const { tenantId, companyId, projectId } = key;
    const [last] = await tx
      .select({ version: customerOffers.version })
      .from(customerOffers)
      .where(visible(key))
      .orderBy(desc(customerOffers.version))
      .limit(1);
    if (!expectedPreviousVersion(last, body.version)) {
      return null;
    }
    const [row] = await tx
      .insert(customerOffers)
      .values({
        tenantId,
        companyId,
        projectId,
        createdBy,
        createdByName: by,
        projectName,
        companyName,
        estimateId: body.estimateId,
        document,
        supplement,
        title: body.title,
        version: body.version + 1,
      })
      .onConflictDoNothing()
      .returning({ ...fields, document: customerOffers.document });
    if (!row) {
      return null;
    }
    await commercialEvent(tx, key, "customer_offer");
    return { ...row, at: row.at.toISOString() };
  }
}
