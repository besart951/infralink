import { sql } from "drizzle-orm";
import { tenantMembers } from "../db/schema/index.ts";

/** FA-101, ADR 0003. Präsenz und Sperren zeigen nur Namen des aktuellen Mandanten. */
export const memberName = sql<string>`coalesce(nullif(trim(${tenantMembers.displayName}), ''), 'Andere Person')`;
