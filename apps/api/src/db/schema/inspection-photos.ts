import { sql } from "drizzle-orm";
import { check, foreignKey, pgTable, uuid, index } from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { bytea } from "./exports.ts";
import { inspectionRounds } from "./inspection-rounds.ts";
export const inspectionPhotos = pgTable(
  "inspection_photo",
  {
    ...tenantColumns(),
    roundId: uuid("round_id").notNull(),
    content: bytea("content").notNull(),
  },
  (t) => [
    foreignKey({
      name: "inspection_photo_round_fk",
      columns: [t.tenantId, t.roundId],
      foreignColumns: [inspectionRounds.tenantId, inspectionRounds.id],
    }),
    index("inspection_photo_round_idx").on(t.tenantId, t.roundId),
    check(
      "inspection_photo_length_ck",
      sql`${t.version}=1 and octet_length(${t.content}) between 1 and 1048576`,
    ),
    tenantPolicy("inspection_photo"),
  ],
).enableRLS();
