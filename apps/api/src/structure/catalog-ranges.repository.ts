import type { PlantCodeRange } from "@infralink/domain";
import { and, desc, eq } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import { catalogVersions, plantCodeRanges } from "../db/schema/index.ts";

/** Anlageart-Bereiche (B2) der neuesten veröffentlichten Katalogversion für PR-08. */
export class CatalogRangeRepository {
  /** `undefined`, solange kein Katalog veröffentlicht ist; dann prüft PR-08 nur das Format. */
  async publishedPlantRanges(tx: TenantTx): Promise<ReadonlyArray<PlantCodeRange> | undefined> {
    const [version] = await tx
      .select({ id: catalogVersions.id })
      .from(catalogVersions)
      .where(eq(catalogVersions.status, "published"))
      .orderBy(desc(catalogVersions.number))
      .limit(1);
    if (version === undefined) {
      return undefined;
    }
    const rows = await tx
      .select({ from: plantCodeRanges.fromCode, to: plantCodeRanges.toCode })
      .from(plantCodeRanges)
      .where(and(eq(plantCodeRanges.catalogVersionId, version.id)));
    return rows;
  }
}
