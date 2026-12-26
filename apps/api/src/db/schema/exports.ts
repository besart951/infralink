import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { tenantColumns, tenantPolicy } from "./columns.ts";

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Art eines Exportauftrags (ADR 0005). */
export const EXPORT_KINDS = [
  "b5-xlsx",
  "b5-reference",
  "controller-csv",
  "controller-ede",
  "tenant-json",
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_STATUSES = ["queued", "running", "done", "failed"] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/** Parameter eines Auftrags: Schaltschrank oder Controller, optional eine Revision. */
export type ExportParams = {
  readonly cabinetId?: string;
  readonly controllerId?: string;
  readonly revisionId?: string;
};

/**
 * Exportauftrag mit Fortschritt (NFA-104, ADR 0005). Den Auftrag und seine Datei sieht nur, wer ihn angelegt hat;
 * nach 24 h löscht der Worker ihn.
 */
export const exportJobs = pgTable(
  "export_job",
  {
    ...tenantColumns(),
    kind: varchar("kind", { length: 24 }).$type<ExportKind>().notNull(),
    params: jsonb("params").$type<ExportParams>().notNull().default({}),
    status: varchar("status", { length: 16 }).$type<ExportStatus>().notNull().default("queued"),
    progress: integer("progress").notNull().default(0),
    fileName: text("file_name"),
    contentType: text("content_type"),
    content: bytea("content"),
    error: text("error"),
    createdBy: uuid("created_by").notNull(),
    /** Wie oft der Auftrag geholt wurde; nach 3 Versuchen schlägt er fehl (ADR 0005). */
    attempts: integer("attempts").notNull().default(0),
    /** Kennung des laufenden Versuchs; nur dieser darf Fortschritt und Ergebnis schreiben. */
    claimToken: uuid("claim_token"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '24 hours'`),
  },
  (t) => [
    check("export_job_progress_ck", sql`${t.progress} between 0 and 100`),
    index("export_job_queue_ix").on(t.status, t.createdAt),
    index("export_job_owner_ix").on(t.tenantId, t.createdBy, t.createdAt),
    tenantPolicy("export_job"),
  ],
).enableRLS();
