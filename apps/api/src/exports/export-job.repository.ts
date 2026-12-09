import { Injectable } from "@nestjs/common";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database, TenantTx } from "../db/database.ts";
import type { ExportKind, ExportParams } from "../db/schema/index.ts";
import { exportJobs } from "../db/schema/index.ts";

export type ExportJobRow = typeof exportJobs.$inferSelect;
/** Ein geholter Auftrag; nur der Versuch mit dieser Kennung schreibt Fortschritt und Ergebnis. */
export type ExportClaim = {
  readonly id: string;
  readonly tenantId: string;
  readonly token: string;
};
/** Auftrag ohne Datei, für Listen und Fortschritt. */
export type ExportJobSummary = Omit<ExportJobRow, "content">;

const SUMMARY = {
  id: exportJobs.id,
  tenantId: exportJobs.tenantId,
  version: exportJobs.version,
  createdAt: exportJobs.createdAt,
  updatedAt: exportJobs.updatedAt,
  kind: exportJobs.kind,
  params: exportJobs.params,
  status: exportJobs.status,
  progress: exportJobs.progress,
  fileName: exportJobs.fileName,
  contentType: exportJobs.contentType,
  error: exportJobs.error,
  createdBy: exportJobs.createdBy,
  attempts: exportJobs.attempts,
  claimToken: exportJobs.claimToken,
  startedAt: exportJobs.startedAt,
  finishedAt: exportJobs.finishedAt,
  expiresAt: exportJobs.expiresAt,
};

/** Nur der laufende Versuch darf schreiben; ein abgelöster Worker ändert nichts mehr. */
function owned(claim: ExportClaim) {
  return and(
    eq(exportJobs.id, claim.id),
    eq(exportJobs.status, "running"),
    eq(exportJobs.claimToken, claim.token),
  );
}

/** Exportaufträge (ADR 0005). Der Ersteller sieht nur seine eigenen. */
@Injectable()
export class ExportJobRepository {
  async create(
    tx: TenantTx,
    values: {
      readonly tenantId: string;
      readonly createdBy: string;
      readonly kind: ExportKind;
      readonly params: ExportParams;
    },
  ): Promise<ExportJobSummary> {
    const [row] = await tx.insert(exportJobs).values(values).returning(SUMMARY);
    if (row === undefined) {
      throw new Error("Exportauftrag nicht angelegt");
    }
    return row;
  }

  async find(tx: TenantTx, id: string, createdBy: string): Promise<ExportJobSummary | undefined> {
    const [row] = await tx
      .select(SUMMARY)
      .from(exportJobs)
      .where(and(eq(exportJobs.id, id), eq(exportJobs.createdBy, createdBy)));
    return row;
  }

  async file(
    tx: TenantTx,
    id: string,
    createdBy: string,
  ): Promise<Pick<ExportJobRow, "fileName" | "contentType" | "content" | "status"> | undefined> {
    const [row] = await tx
      .select({
        fileName: exportJobs.fileName,
        contentType: exportJobs.contentType,
        content: exportJobs.content,
        status: exportJobs.status,
      })
      .from(exportJobs)
      .where(
        and(
          eq(exportJobs.id, id),
          eq(exportJobs.createdBy, createdBy),
          sql`${exportJobs.expiresAt} > now()`,
        ),
      );
    return row;
  }

  async listMine(tx: TenantTx, createdBy: string): Promise<ReadonlyArray<ExportJobSummary>> {
    return tx
      .select(SUMMARY)
      .from(exportJobs)
      .where(eq(exportJobs.createdBy, createdBy))
      .orderBy(desc(exportJobs.createdAt))
      .limit(50);
  }

  /** Nächsten Auftrag über alle Mandanten holen, genau einmal (`claim_export_job`). */
  async claim(db: Database): Promise<ExportClaim | undefined> {
    const result = await db.execute<{ job_id: string; job_tenant: string; job_token: string }>(
      sql`select job_id, job_tenant, job_token from claim_export_job()`,
    );
    const [row] = result.rows;
    return row === undefined
      ? undefined
      : { id: row.job_id, tenantId: row.job_tenant, token: row.job_token };
  }

  async findForWorker(tx: TenantTx, id: string): Promise<ExportJobSummary | undefined> {
    const [row] = await tx.select(SUMMARY).from(exportJobs).where(eq(exportJobs.id, id));
    return row;
  }

  async progress(tx: TenantTx, claim: ExportClaim, progress: number): Promise<void> {
    await tx
      .update(exportJobs)
      .set({ progress: Math.max(0, Math.min(99, Math.round(progress))), updatedAt: sql`now()` })
      .where(owned(claim));
  }

  async complete(
    tx: TenantTx,
    claim: ExportClaim,
    file: { readonly fileName: string; readonly contentType: string; readonly content: Buffer },
  ): Promise<void> {
    await tx
      .update(exportJobs)
      .set({
        ...file,
        status: "done",
        progress: 100,
        finishedAt: sql`now()`,
        updatedAt: sql`now()`,
        claimToken: null,
      })
      .where(owned(claim));
  }

  async fail(tx: TenantTx, claim: ExportClaim, error: string): Promise<void> {
    await tx
      .update(exportJobs)
      .set({
        status: "failed",
        error,
        finishedAt: sql`now()`,
        updatedAt: sql`now()`,
        claimToken: null,
      })
      .where(owned(claim));
  }

  async prune(db: Database): Promise<void> {
    await db.execute(sql`select prune_export_jobs()`);
  }
}
