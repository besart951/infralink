import type { InstanceAssignment, InstanceOrigin } from "@infralink/domain";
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
import { spsControllers } from "./structure.ts";

/** FA-823 · Nur der geprüfte Ausschnitt pro Übernahme bleibt erhalten. */
export const instanceImports = pgTable(
  "instance_import",
  {
    ...tenantColumns(),
    controllerId: uuid("controller_id").notNull(),
    deviceInstance: integer("device_instance").notNull(),
    createdBy: uuid("created_by").notNull(),
    author: text("author").notNull(),
    kind: text("kind").$type<InstanceOrigin>().notNull(),
    revision: text("revision").notNull(),
    checksum: text("checksum").notNull(),
    assignments: jsonb("assignments").$type<ReadonlyArray<InstanceAssignment>>().notNull(),
  },
  (t) => [
    unique("instance_import_version_uq").on(t.tenantId, t.controllerId, t.version),
    foreignKey({
      name: "instance_import_controller_fk",
      columns: [t.tenantId, t.controllerId],
      foreignColumns: [spsControllers.tenantId, spsControllers.id],
    }),
    check(
      "instance_import_valid_ck",
      sql`${t.version} > 0 and ${t.deviceInstance} between 0 and 4194302 and ${t.kind} in ('sps','engineering') and ${t.checksum} ~ '^[0-9a-f]{64}$' and length(btrim(${t.revision})) between 1 and 160 and jsonb_typeof(${t.assignments}) = 'array' and jsonb_array_length(${t.assignments}) > 0`,
    ),
    tenantPolicy("instance_import"),
  ],
).enableRLS();
