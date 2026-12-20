import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { ExportJobSummary } from "./export-job.repository.ts";
import {
  cabinetExportBody,
  controllerExportBody,
  exportJobListSchema,
  exportJobSchema,
  revisionExportBody,
} from "./exports.schemas.ts";
import type {
  CabinetExportBody,
  ControllerExportBody,
  RevisionExportBody,
} from "./exports.schemas.ts";
import { ExportsService } from "./exports.service.ts";
import type { ExportError } from "./exports.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: ExportError): never {
  switch (error.code) {
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "FORBIDDEN":
      throw apiError(403, "FORBIDDEN", "Keine Berechtigung für diesen Export.");
    case "REVISION_TOO_OLD":
      throw apiError(
        409,
        "REVISION_TOO_OLD",
        "Diese Revision enthält keinen vollen B5-Stand und lässt sich nicht als B5 oder CSV exportieren.",
      );
    case "NOT_READY":
      throw apiError(409, "NOT_READY", "Die Datei ist noch nicht fertig.");
    default:
      return error satisfies never;
  }
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: ExportError },
): T {
  return result.ok ? result.value : httpError(result.error);
}

function toJob(row: ExportJobSummary): Dto<typeof exportJobSchema> {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    progress: row.progress,
    fileName: row.fileName,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt === null ? null : row.finishedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

/** Dateiname für Content-Disposition: ASCII-Ersatz plus UTF-8-Variante (RFC 6266). */
function disposition(fileName: string): string {
  const ascii = fileName.replaceAll(/[^\u0020-\u007e]/g, "_").replaceAll('"', "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

@ApiTags("Export")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  /** B5-Export eines Schaltschranks als .xlsx, als Hintergrundauftrag (Pflichtenheft 6.4, NFA-104). */
  @Post("cabinets/:id/exports")
  @ZodResponse(201, exportJobSchema)
  async exportCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: cabinetExportBody }) body: CabinetExportBody,
  ): Promise<Dto<typeof exportJobSchema>> {
    return toJob(unwrap(await this.exports.request(context, body.kind, { cabinetId: id })));
  }

  /** CSV wie B5 oder EDE-Prüfpaket eines Controllers (Pflichtenheft 6.5 und 6.6). */
  @Post("controllers/:id/exports")
  @ZodResponse(201, exportJobSchema)
  async exportController(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: controllerExportBody }) body: ControllerExportBody,
  ): Promise<Dto<typeof exportJobSchema>> {
    return toJob(unwrap(await this.exports.request(context, body.kind, { controllerId: id })));
  }

  /** B5 oder CSV einer Revision; dieselbe Revision ergibt dieselbe Datei (Kapitel 6). */
  @Post("revisions/:id/exports")
  @ZodResponse(201, exportJobSchema)
  async exportRevision(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: revisionExportBody }) body: RevisionExportBody,
  ): Promise<Dto<typeof exportJobSchema>> {
    return toJob(unwrap(await this.exports.request(context, body.kind, { revisionId: id })));
  }

  /** Vollständiger Datenexport des Mandanten als JSON, nur Mandanten-Admins (Pflichtenheft 7.5). */
  @Post("tenant/exports")
  @ZodResponse(201, exportJobSchema)
  async exportTenant(
    @CurrentTenant() context: TenantContext,
  ): Promise<Dto<typeof exportJobSchema>> {
    return toJob(unwrap(await this.exports.request(context, "tenant-json", {})));
  }

  /** Eigene Aufträge der letzten 24 h. */
  @Get("export-jobs")
  @ZodResponse(200, exportJobListSchema)
  async jobs(@CurrentTenant() context: TenantContext): Promise<Dto<typeof exportJobListSchema>> {
    return (await this.exports.jobsOf(context)).map(toJob);
  }

  /** Fortschritt eines Auftrags. */
  @Get("export-jobs/:id")
  @ZodResponse(200, exportJobSchema)
  async job(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof exportJobSchema>> {
    return toJob(unwrap(await this.exports.job(context, id)));
  }

  /** Fertige Datei herunterladen. */
  @Get("export-jobs/:id/file")
  @ApiProduces("application/octet-stream")
  async download(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const file = unwrap(await this.exports.file(context, id));
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: disposition(file.fileName),
      length: file.content.length,
    });
  }
}
