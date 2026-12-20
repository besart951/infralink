import { errorCategory } from "../error-category.ts";
import type {
  B5Reference,
  B5Controller,
  CatalogContent,
  EdeError,
  Result,
} from "@infralink/domain";
import {
  b5WorkbookSheets,
  b5Csv,
  edePreview,
  parseCabinetNumber,
  b5FileName,
  b5FromJson,
  err,
  ok,
} from "@infralink/domain";
import { Injectable, Logger } from "@nestjs/common";
import { strToU8, zipSync } from "fflate";
import { sql } from "drizzle-orm";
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
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import { AccountRepository } from "../tenancy/account.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { ExportDataRepository } from "./export-data.repository.ts";
import type { TenantData } from "./export-data.repository.ts";
import type { ExportClaim, ExportJobSummary } from "./export-job.repository.ts";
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
    private readonly cabinets: CabinetRepository,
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
    if (params.cabinetId !== undefined && (kind === "b5-xlsx" || kind === "b5-reference")) {
      // Gleiche Prüfung wie beim Export selbst; die Daten werden hier nicht gebraucht.
      const cabinet = await this.devices.cabinetExport(tx, context, params.cabinetId);
      if (!cabinet.ok) {
        return err(fromDevices(cabinet.error));
      }
      if (
        kind === "b5-reference" &&
        !(await this.cabinets.hasB5Reference(tx, params.cabinetId, context.tenantId))
      ) {
        return err(NOT_FOUND);
      }
      return ok(undefined);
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
        const job = await this.jobs.find(tx, id, context.userId);
        const file = await this.jobs.file(tx, id, context.userId);
        if (job === undefined || file === undefined) {
          return err(NOT_FOUND);
        }
        // Rechte beim Herunterladen noch einmal: wer den Zugriff verloren hat, erhält die Datei nicht.
        const allowed = await this.check(tx, context, job.kind, job.params);
        if (!allowed.ok) {
          return allowed;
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

  /**
   * Einen geholten Auftrag ausführen. In der Transaktion werden nur Daten gelesen; Excel, CSV und JSON entstehen
   * danach, damit keine Transaktion lange offen steht (ADR 0005). Fehler landen am Auftrag, nie als Absturz.
   */
  async run(claim: ExportClaim): Promise<void> {
    const db = this.database.db;
    const job = await inTenantTransaction(db, claim.tenantId, async (tx) =>
      this.jobs.findForWorker(tx, claim.id),
    );
    if (job === undefined) {
      return;
    }
    const progress = async (value: number) =>
      inTenantTransaction(db, claim.tenantId, async (tx) => this.jobs.progress(tx, claim, value));
    try {
      const context = await this.contextOf(claim.tenantId, job.createdBy);
      if (context === undefined) {
        await this.finish(claim, err({ code: "FORBIDDEN" }));
        return;
      }
      await progress(5);
      const data = await inTenantSnapshot(db, claim.tenantId, async (tx) => {
        // Grosse Mandanten brauchen länger als das übliche Limit pro Abfrage.
        await tx.execute(sql`set local statement_timeout = '10min'`);
        return this.load(tx, context, job);
      });
      await progress(60);
      await this.finish(claim, data.ok ? await render(data.value) : data);
    } catch (error: unknown) {
      this.logger.error("Exportauftrag fehlgeschlagen " + errorCategory(error));
      await this.finish(claim, err({ code: "FAILED" }));
    }
  }

  private async finish(
    claim: ExportClaim,
    file: Result<ExportFile, ExportError | EdeError | { readonly code: "FAILED" }>,
  ): Promise<void> {
    await inTenantTransaction(this.database.db, claim.tenantId, async (tx) =>
      file.ok
        ? this.jobs.complete(tx, claim, file.value)
        : this.jobs.fail(tx, claim, failureText(file.error)),
    );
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

  /** Daten des Auftrags im festen Stand lesen; die Rechte gelten mit dem Stand von jetzt. */
  private async load(
    tx: TenantTx,
    context: TenantContext,
    job: ExportJobSummary,
  ): Promise<Result<ExportData, ExportError>> {
    const allowed = await this.check(tx, context, job.kind, job.params);
    if (!allowed.ok) {
      return allowed;
    }
    switch (job.kind) {
      case "b5-reference":
      case "b5-xlsx":
      case "controller-ede":
      case "controller-csv": {
        const source = await this.source(tx, context, job.params);
        if (!source.ok) {
          return source;
        }
        if (job.kind === "b5-reference" && job.params.cabinetId) {
          const references = await this.data.references(tx, job.params.cabinetId, context.tenantId);
          return ok({
            kind: job.kind,
            source: {
              ...source.value,
              references: new Map(references.map((ref) => [ref.gaDevice, ref.source])),
            },
          });
        }
        return ok({ kind: job.kind, source: source.value });
      }
      case "tenant-json":
        return ok({
          kind: "tenant-json",
          data: await this.data.tenantData(tx, context.tenantId, async (versionId) =>
            this.catalog.content(tx, versionId),
          ),
          exportedAt: new Date(),
        });
      default:
        return job.kind satisfies never;
    }
  }

  /** Blätter und Katalog für B5 oder CSV: aktueller Stand eines Schranks/Controllers oder eine Revision. */
  private async source(
    tx: TenantTx,
    context: TenantContext,
    params: ExportParams,
  ): Promise<Result<ExportSource, ExportError>> {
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
        suffix: suffixOf(sheets[0]?.cabinetNumber ?? ""),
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
}

type ExportSource = {
  readonly references?: ReadonlyMap<string, B5Reference>;
  readonly buildingGroup: number;
  readonly firstPlant: number;
  readonly suffix: number;
  readonly sheets: ReadonlyArray<B5Controller>;
  readonly catalog: CatalogContent | undefined;
  readonly day: string;
};

/** Gelesene Daten eines Auftrags, bereit zum Schreiben der Datei. */
type ExportData =
  | {
      readonly kind: "b5-reference" | "b5-xlsx" | "controller-csv" | "controller-ede";
      readonly source: ExportSource;
    }
  | { readonly kind: "tenant-json"; readonly data: TenantData; readonly exportedAt: Date };

/** Zusatz eines Medienschranks aus der Schaltschrank-Nr. im Snapshot, z. B. «228_6500.01» → 1. */
function suffixOf(cabinetNumber: string): number {
  const parsed = parseCabinetNumber(cabinetNumber);
  return parsed.ok ? parsed.value.suffix : 0;
}

/** Datei aus den gelesenen Daten, ausserhalb jeder Transaktion. */
async function render(data: ExportData): Promise<Result<ExportFile, EdeError>> {
  switch (data.kind) {
    case "b5-reference":
    case "b5-xlsx": {
      const { sheets, catalog } = data.source;
      const historical = data.kind === "b5-reference";
      return ok({
        fileName:
          (historical ? "Referenz_" : "") + b5FileName(data.source, data.source.day, "xlsx"),
        contentType: XLSX,
        content: await writeWorkbook(b5WorkbookSheets(sheets, catalog, data.source.references)),
      });
    }
    case "controller-ede": {
      const { sheets, day } = data.source;
      const controller = sheets[0];
      if (!controller) {
        return err({ code: "EDE_INPUT", message: "Controller fehlt. Bitte die Auswahl prüfen." });
      }
      const { gaDevice, deviceInstance } = controller;
      const result = edePreview({
        gaDevice,
        deviceInstance,
        day,
        objects: sheets.flatMap((sheet) =>
          sheet.plants.flatMap((plant) => plant.devices.flatMap((device) => device.objects)),
        ),
      });
      if (!result.ok) {
        return result;
      }
      const { files, proposed } = result.value;
      const archive = zipSync(
        Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
        { mtime: new Date(2000, 0, 1) },
      );
      return ok({
        fileName: `EDE_Pruefausgabe_${gaDevice}_${day.replaceAll("-", "_")}_${proposed}_Vorschlaege.zip`,
        contentType: "application/zip",
        content: Buffer.from(archive),
      });
    }
    case "controller-csv": {
      const first = data.source.sheets[0];
      const name = first === undefined ? "Controller" : first.deviceName;
      return ok({
        fileName: `${name}_${data.source.day.replaceAll("-", "_")}.csv`,
        contentType: CSV,
        content: Buffer.from(BOM + b5Csv(data.source.sheets), "utf8"),
      });
    }
    case "tenant-json": {
      // Ohne Einrückung: grosse Mandanten bleiben so deutlich kleiner.
      const document = {
        schemaVersion: 1,
        exportedAt: data.exportedAt.toISOString(),
        ...data.data,
      };
      return ok({
        fileName: `InfraLink_Mandant_${swissDay(data.exportedAt).replaceAll("-", "_")}.json`,
        contentType: JSON_TYPE,
        content: Buffer.from(JSON.stringify(document), "utf8"),
      });
    }
    default:
      return data satisfies never;
  }
}

function failureText(error: ExportError | EdeError | { readonly code: "FAILED" }): string {
  switch (error.code) {
    case "EDE_INPUT":
      return error.message;
    case "FAILED":
      return "Der Export ist fehlgeschlagen. Bitte erneut versuchen.";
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
