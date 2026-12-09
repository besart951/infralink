import type { B5Controller, CatalogContent, Result } from "@infralink/domain";
import {
  b5ControllerRows,
  b5Csv,
  b5FileName,
  b5FromJson,
  b5SheetName,
  catalogSheets,
  err,
  ok,
} from "@infralink/domain";
import { Injectable, Logger } from "@nestjs/common";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import type { ExportKind, ExportParams } from "../db/schema/index.ts";
import {
  inTenantResult,
  inTenantSnapshot,
  inTenantTransaction,
} from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import type { FieldDeviceError } from "../devices/field-device.service.ts";
import { ReviewRepository } from "../review/review.repository.ts";
import type { RevisionRow } from "../review/review.repository.ts";
import { AccountRepository } from "../tenancy/account.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { ExportDataRepository } from "./export-data.repository.ts";
import type { ExportJobSummary } from "./export-job.repository.ts";
import { ExportJobRepository } from "./export-job.repository.ts";
import { writeWorkbook } from "./workbook.ts";

export type ExportError =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "FORBIDDEN" }
  /** Revision aus M9 ohne vollen B5-Stand (Snapshot Version 1, ADR 0005). */
  | { readonly code: "REVISION_TOO_OLD" }
  /** Die Datei ist (noch) nicht fertig. */
  | { readonly code: "NOT_READY" };

const NOT_FOUND = { code: "NOT_FOUND" } as const;

export type ExportFile = {
  readonly fileName: string;
  readonly contentType: string;
  readonly content: Buffer;
};

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CSV = "text/csv; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
/** Mit BOM erkennt Excel UTF-8 in CSV-Dateien. */
const BOM = "﻿";

function fromDevices(error: FieldDeviceError): ExportError {
  return error.code === "NOT_FOUND" ? NOT_FOUND : { code: "FORBIDDEN" };
}

/** Heutiges Datum in der Schweiz als «YYYY-MM-DD», für Dateinamen (Pflichtenheft 6.4). */
function swissDay(date: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" }).format(date);
}

/** Mandanten-Admins: Admins des Bauherrn (ADR 0003). */
function isTenantAdmin(context: TenantContext): boolean {
  return context.member.isAdmin && context.member.companyType === "owner";
}

/** Fortschritt melden; der Worker schreibt ihn in eigenen kurzen Transaktionen. */
type Progress = (value: number) => Promise<void>;

/** Exportaufträge anlegen, ausführen und abholen (Pflichtenheft Kapitel 6, NFA-104, ADR 0005). */
@Injectable()
export class ExportsService {
  private readonly logger = new Logger(ExportsService.name);

  constructor(
    private readonly database: DatabaseClient,
    private readonly jobs: ExportJobRepository,
    private readonly devices: FieldDeviceService,
    private readonly reviews: ReviewRepository,
    private readonly catalog: CatalogRepository,
    private readonly data: ExportDataRepository,
    private readonly accounts: AccountRepository,
  ) {}

  /**
   * Auftrag anlegen. Die Rechte prüft der Server jetzt und beim Ausführen noch einmal mit dem Stand von dann.
   */
  async request(
    context: TenantContext,
    kind: ExportKind,
    params: ExportParams,
  ): Promise<Result<ExportJobSummary, ExportError>> {
    return inTenantResult<ExportJobSummary, ExportError>(
      this.database.db,
      context.tenantId,
      async (tx) => {
        const allowed = await this.check(tx, context, kind, params);
        if (!allowed.ok) {
          return allowed;
        }
        return ok(
          await this.jobs.create(tx, {
            tenantId: context.tenantId,
            createdBy: context.userId,
            kind,
            params,
          }),
        );
      },
    );
  }

  private async check(
    tx: TenantTx,
    context: TenantContext,
    kind: ExportKind,
    params: ExportParams,
  ): Promise<Result<undefined, ExportError>> {
    if (kind === "tenant-json") {
      return isTenantAdmin(context) ? ok(undefined) : err({ code: "FORBIDDEN" });
    }
    if (params.revisionId !== undefined) {
      const revision = await this.revisionOf(tx, context, params.revisionId);
      return revision.ok ? ok(undefined) : revision;
    }
    if (params.controllerId !== undefined) {
      const access = await this.devices.controllerAccess(tx, context, params.controllerId);
      return access.ok ? ok(undefined) : err(fromDevices(access.error));
    }
    if (params.cabinetId !== undefined && kind === "b5-xlsx") {
      // Gleiche Prüfung wie beim Export selbst; die Daten werden hier nicht gebraucht.
      const cabinet = await this.devices.cabinetExport(tx, context, params.cabinetId);
      return cabinet.ok ? ok(undefined) : err(fromDevices(cabinet.error));
    }
    return err(NOT_FOUND);
  }

  private async revisionOf(
    tx: TenantTx,
    context: TenantContext,
    revisionId: string,
  ): Promise<Result<RevisionRow, ExportError>> {
    const revision = await this.reviews.revision(tx, revisionId);
    if (revision === undefined) {
      return err(NOT_FOUND);
    }
    const access = await this.devices.controllerAccess(tx, context, revision.controllerId);
    if (!access.ok) {
      return err(fromDevices(access.error));
    }
    return revision.snapshot.b5 === undefined ? err({ code: "REVISION_TOO_OLD" }) : ok(revision);
  }

  async job(context: TenantContext, id: string): Promise<Result<ExportJobSummary, ExportError>> {
    return inTenantResult<ExportJobSummary, ExportError>(
      this.database.db,
      context.tenantId,
      async (tx) => {
        const job = await this.jobs.find(tx, id, context.userId);
        return job === undefined ? err(NOT_FOUND) : ok(job);
      },
    );
  }

  async jobsOf(context: TenantContext): Promise<ReadonlyArray<ExportJobSummary>> {
    return inTenantTransaction(this.database.db, context.tenantId, async (tx) =>
      this.jobs.listMine(tx, context.userId),
    );
  }

  async file(context: TenantContext, id: string): Promise<Result<ExportFile, ExportError>> {
    return inTenantResult<ExportFile, ExportError>(
      this.database.db,
      context.tenantId,
      async (tx) => {
        const file = await this.jobs.file(tx, id, context.userId);
        if (file === undefined) {
          return err(NOT_FOUND);
        }
        if (
          file.status !== "done" ||
          file.content === null ||
          file.fileName === null ||
          file.contentType === null
        ) {
          return err({ code: "NOT_READY" });
        }
        return ok({
          fileName: file.fileName,
          contentType: file.contentType,
          content: file.content,
        });
      },
    );
  }

  // ── Ausführen (Worker) ───────────────────────────────────────────────────

  /** Einen geholten Auftrag ausführen; Fehler landen am Auftrag, nie als Absturz des Workers. */
  async run(jobId: string, tenantId: string): Promise<void> {
    const db = this.database.db;
    const job = await inTenantTransaction(db, tenantId, async (tx) =>
      this.jobs.findForWorker(tx, jobId),
    );
    if (job === undefined) {
      return;
    }
    const progress: Progress = async (value) =>
      inTenantTransaction(db, tenantId, async (tx) => this.jobs.progress(tx, jobId, value));
    try {
      const context = await this.contextOf(tenantId, job.createdBy);
      const file =
        context === undefined
          ? err({ code: "FORBIDDEN" } as const)
          : await inTenantSnapshot(db, tenantId, async (tx) =>
              this.generate(tx, context, job, progress),
            );
      await inTenantTransaction(db, tenantId, async (tx) =>
        file.ok
          ? this.jobs.complete(tx, jobId, file.value)
          : this.jobs.fail(tx, jobId, failureText(file.error)),
      );
    } catch (error: unknown) {
      this.logger.error(`Exportauftrag ${jobId} fehlgeschlagen`, error);
      await inTenantTransaction(db, tenantId, async (tx) =>
        this.jobs.fail(tx, jobId, "Der Export ist fehlgeschlagen. Bitte erneut versuchen."),
      );
    }
  }

  /** Kontext des Erstellers beim Ausführen: Ist er nicht mehr Mitglied, schlägt der Auftrag fehl. */
  private async contextOf(tenantId: string, userId: string): Promise<TenantContext | undefined> {
    const memberships = await this.accounts.tenantsOf(this.database.db, userId);
    const membership = memberships.find((entry) => entry.tenantId === tenantId);
    if (
      membership === undefined ||
      (membership.companyType !== "owner" &&
        membership.companyType !== "planner" &&
        membership.companyType !== "contractor")
    ) {
      return undefined;
    }
    return {
      tenantId,
      userId,
      member: {
        userId,
        companyId: membership.companyId,
        companyType: membership.companyType,
        isAdmin: membership.isAdmin,
      },
    };
  }

  private async generate(
    tx: TenantTx,
    context: TenantContext,
    job: ExportJobSummary,
    progress: Progress,
  ): Promise<Result<ExportFile, ExportError>> {
    const allowed = await this.check(tx, context, job.kind, job.params);
    if (!allowed.ok) {
      return allowed;
    }
    switch (job.kind) {
      case "b5-xlsx":
        return this.b5(tx, context, job.params, progress);
      case "controller-csv":
        return this.csv(tx, context, job.params);
      case "tenant-json":
        return ok(await this.tenantJson(tx, context, progress));
      default:
        return job.kind satisfies never;
    }
  }

  /** Blätter und Katalog für B5 oder CSV: aktueller Stand eines Schranks/Controllers oder eine Revision. */
  private async source(
    tx: TenantTx,
    context: TenantContext,
    params: ExportParams,
  ): Promise<
    Result<
      {
        readonly buildingGroup: number;
        readonly firstPlant: number;
        readonly sheets: ReadonlyArray<B5Controller>;
        readonly catalog: CatalogContent | undefined;
        readonly day: string;
      },
      ExportError
    >
  > {
    if (params.revisionId !== undefined) {
      const revision = await this.revisionOf(tx, context, params.revisionId);
      if (!revision.ok) {
        return revision;
      }
      const sheets = (revision.value.snapshot.b5 ?? []).map(b5FromJson);
      const catalogVersionId = revision.value.snapshot.catalogVersionId;
      return ok({
        buildingGroup: sheets[0]?.buildingGroup ?? 0,
        firstPlant: sheets[0]?.firstPlant ?? 0,
        sheets,
        catalog:
          catalogVersionId === undefined
            ? undefined
            : await this.catalog.content(tx, catalogVersionId),
        // Datum der Revision: dieselbe Revision ergibt dieselbe Datei (Kapitel 6).
        day: swissDay(revision.value.createdAt),
      });
    }
    const model =
      params.controllerId !== undefined
        ? await this.devices.exportModel(tx, context, params.controllerId)
        : await this.devices.cabinetExport(tx, context, params.cabinetId ?? "");
    if (!model.ok) {
      return err(fromDevices(model.error));
    }
    return ok({ ...model.value, day: swissDay(new Date()) });
  }

  private async b5(
    tx: TenantTx,
    context: TenantContext,
    params: ExportParams,
    progress: Progress,
  ): Promise<Result<ExportFile, ExportError>> {
    const source = await this.source(tx, context, params);
    if (!source.ok) {
      return source;
    }
    const { sheets, catalog } = source.value;
    const controllerSheets = [];
    for (const [index, sheet] of sheets.entries()) {
      controllerSheets.push({
        name: b5SheetName(sheet.gaDevice),
        rows: b5ControllerRows(sheet),
        controller: true,
      });
      await progress(((index + 1) / (sheets.length + 1)) * 90);
    }
    const supplements = (catalog === undefined ? [] : catalogSheets(catalog)).map((sheet) => ({
      ...sheet,
      controller: false,
    }));
    const content = await writeWorkbook([...controllerSheets, ...supplements]);
    return ok({
      fileName: b5FileName(
        source.value.buildingGroup,
        source.value.firstPlant,
        source.value.day,
        "xlsx",
      ),
      contentType: XLSX,
      content,
    });
  }

  private async csv(
    tx: TenantTx,
    context: TenantContext,
    params: ExportParams,
  ): Promise<Result<ExportFile, ExportError>> {
    const source = await this.source(tx, context, params);
    if (!source.ok) {
      return source;
    }
    const first = source.value.sheets[0];
    const name = first === undefined ? "Controller" : first.deviceName;
    return ok({
      fileName: `${name}_${source.value.day.replaceAll("-", "_")}.csv`,
      contentType: CSV,
      content: Buffer.from(BOM + b5Csv(source.value.sheets), "utf8"),
    });
  }

  private async tenantJson(
    tx: TenantTx,
    context: TenantContext,
    progress: Progress,
  ): Promise<ExportFile> {
    const now = new Date();
    const data = await this.data.tenantData(
      tx,
      context.tenantId,
      async (versionId) => this.catalog.content(tx, versionId),
      async (done, total) => progress((done / total) * 95),
    );
    const document = { schemaVersion: 1, exportedAt: now.toISOString(), ...data };
    return {
      fileName: `InfraLink_Mandant_${swissDay(now).replaceAll("-", "_")}.json`,
      contentType: JSON_TYPE,
      content: Buffer.from(JSON.stringify(document, null, 2), "utf8"),
    };
  }
}

function failureText(error: ExportError): string {
  switch (error.code) {
    case "NOT_FOUND":
      return "Nicht gefunden oder kein Zugriff mehr.";
    case "FORBIDDEN":
      return "Keine Berechtigung für diesen Export.";
    case "REVISION_TOO_OLD":
      return "Diese Revision enthält keinen vollen B5-Stand und lässt sich nicht exportieren.";
    case "NOT_READY":
      return "Die Datei ist noch nicht fertig.";
    default:
      return error satisfies never;
  }
}
