import type { EdeAssignment, EDE_PROPOSAL, InstanceOrigin } from "@infralink/domain";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";
import { bytea } from "./exports.ts";
import { controllerRevisions } from "./review.ts";
import { spsControllers } from "./structure.ts";

type Origin = {
  readonly version: number;
  readonly revision: string;
  readonly kind: InstanceOrigin;
  readonly checksum: string;
};
export type DeliveryManifest = {
  readonly controller: string;
  readonly deviceInstance: number;
  readonly format: typeof EDE_PROPOSAL;
  readonly revision: { readonly number: number; readonly name: string } | null;
  readonly files: ReadonlyArray<{
    readonly name: string;
    readonly checksum: string;
    readonly bytes: number;
  }>;
  readonly count: number;
  readonly sources: ReadonlyArray<Origin>;
};

function identity() {
  return {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
  };
}

/** FA-824 · Inhalt und Liste sind ein unveränderlicher Stand. Die Freigabe folgt separat. */
export const edeDeliveries = pgTable(
  "ede_delivery",
  {
    ...identity(),
    revisionNumber: integer("revision_number"),
    manifest: jsonb("manifest").$type<DeliveryManifest>().notNull(),
    assignments: jsonb("assignments").$type<ReadonlyArray<EdeAssignment>>().notNull(),
    archive: bytea("archive").notNull(),
    checksum: text("checksum").notNull(),
  },
  (t) => [
    unique("ede_delivery_no_uq").on(t.tenantId, t.controllerId, t.version),
    foreignKey({
      name: "ede_delivery_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),
    foreignKey({
      name: "ede_delivery_revision_fk",
      columns: [t.tenantId, t.controllerId, t.revisionNumber],
      foreignColumns: [
        controllerRevisions.tenantId,
        controllerRevisions.controllerId,
        controllerRevisions.number,
      ],
    }),
    check(
      "ede_delivery_complete_ck",
      sql`${t.version}>0 and ${t.checksum} ~ '^[0-9a-f]{64}$' and octet_length(${t.archive})>0 and jsonb_typeof(${t.assignments})='array' and jsonb_array_length(${t.assignments})>0 and jsonb_array_length(${t.assignments})=(${t.manifest}->>'count')::integer and jsonb_array_length(${t.manifest}->'files')=4`,
    ),
    tenantPolicy("ede_delivery"),
  ],
).enableRLS();

/** Die Versionsnummer ist zugleich der Fremdschlüssel der ausgewählten Lieferung. */
export const edeApprovals = pgTable("ede_approval", identity(), (t) => [
  unique("ede_approval_no_uq").on(t.tenantId, t.controllerId, t.version),
  foreignKey({
    name: "ede_approval_delivery_fk",
    columns: [t.tenantId, t.controllerId, t.version],
    foreignColumns: [edeDeliveries.tenantId, edeDeliveries.controllerId, edeDeliveries.version],
  }),
  tenantPolicy("ede_approval"),
]).enableRLS();
