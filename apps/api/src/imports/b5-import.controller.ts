import {
  Body,
  Controller,
  HttpCode,
  MaxFileSizeValidator,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import { B5ImportService } from "./b5-import.service.ts";
import type { B5ImportFailure, B5ImportReport } from "./b5-import.service.ts";
import { KEEP_INFRALINK } from "./b5-import.service.ts";
import type { B5Choices } from "./b5-import.service.ts";
import { b5ChoicesSchema, b5ImportReportSchema } from "./imports.schemas.ts";
import type { B5ImportReportDto } from "./imports.schemas.ts";

type UploadedWorkbook = { readonly buffer: Buffer };

/** Die fertige Liste 228 1111 00 hat 5.5 MB; grosse Schränke bleiben unter 40 MB. */
const MAX_UPLOAD = 40 * 1024 * 1024;

const fileBody = {
  schema: {
    type: "object" as const,
    required: ["file"],
    properties: { file: { type: "string" as const, format: "binary" } },
  },
};

/** Übernahme: Datei und die Wahl im Abgleich als JSON-Feld `choices` (ADR 0007). */
const applyBody = {
  schema: {
    type: "object" as const,
    required: ["file"],
    properties: {
      file: { type: "string" as const, format: "binary" },
      choices: {
        type: "string" as const,
        description:
          "JSON: { default: file|infralink, fields: { Schlüssel: file|infralink }, versions: { devices, controllers }, confirmedRooms?: { 'Anlage Kürzel': 'Nummer' } }",
      },
    },
  },
};

function choicesOf(body: unknown): B5Choices {
  const raw =
    typeof body === "object" && body !== null && "choices" in body ? body.choices : undefined;
  if (raw === undefined || raw === "") {
    return KEEP_INFRALINK;
  }
  let parsed: unknown;
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw apiError(400, "CHOICES", "Die Wahl im Abgleich ist kein gültiges JSON.");
  }
  const result = b5ChoicesSchema.safeParse(parsed);
  if (!result.success) {
    throw apiError(400, "CHOICES", "Die Wahl im Abgleich ist ungültig.");
  }
  return result.data;
}

const upload = new ParseFilePipe({
  validators: [new MaxFileSizeValidator({ maxSize: MAX_UPLOAD })],
  exceptionFactory: () =>
    apiError(422, "FILE_REQUIRED", "Bitte eine B5-Datei (.xlsx oder .xlsm) bis 40 MB wählen."),
});

function httpError(error: B5ImportFailure): never {
  switch (error.code) {
    case "NOT_FOUND":
      throw apiError(
        404,
        "NOT_FOUND",
        "Projekt oder Schaltschrank nicht verfügbar. Bitte Projekt und Schranknummer prüfen.",
      );
    case "FORBIDDEN":
      throw apiError(
        403,
        "FORBIDDEN",
        "Importieren darf, wer im Projekt Feldgeräte anlegen darf (Bauherr, Planer mit Bearbeitungsrecht in Phase 3).",
      );
    case "NOT_A_WORKBOOK":
      throw apiError(
        422,
        "NOT_A_WORKBOOK",
        "Die Datei ist keine lesbare Excel-Datei (.xlsx oder .xlsm).",
      );
    case "NO_CONTROLLER_SHEETS":
      throw apiError(
        422,
        "NO_CONTROLLER_SHEETS",
        "Die Datei hat keine Blätter «Projekt Controller …».",
      );
    case "NO_CATALOG":
      throw apiError(409, "NO_CATALOG", "Es gibt noch keine veröffentlichte Katalogversion.");
    case "CHECKSUM":
      throw apiError(
        409,
        "CHECKSUM",
        "Die Datei ist nicht dieselbe wie in der Vorschau. Bitte die Vorschau erneut erstellen.",
      );
    case "BLOCKED":
      throw apiError(409, "BLOCKED", error.reasons.join(" "));
    case "APPLY_FAILED":
      throw apiError(409, "APPLY_FAILED", `Nichts übernommen: ${error.reasons.join(" ")}`);
    default:
      return error satisfies never;
  }
}

function toReport(report: B5ImportReport): B5ImportReportDto {
  return {
    ...report,
    structure: [...report.structure],
    roomProposals: report.roomProposals.map((entry) => ({ ...entry, texts: [...entry.texts] })),
    controllers: report.controllers.map((entry) => ({
      ...entry,
      version: entry.version ?? null,
      differences: [...entry.differences],
    })),
    devices: report.devices.map((entry) => ({
      ...entry,
      version: entry.version ?? null,
      lockedBy: entry.lockedBy ?? null,
      note: entry.note ?? null,
      differences: [...entry.differences],
    })),
    variants: [...report.variants],
    issues: [...report.issues],
    blockers: [...report.blockers],
    applied:
      report.applied === undefined
        ? null
        : { ...report.applied, skipped: [...report.applied.skipped] },
  };
}

/** B5-Import pro Projekt (Pflichtenheft 6.2, ADR 0005, ADR 0007). */
@ApiTags("Import")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects/:id/imports/b5")
export class B5ImportController {
  constructor(private readonly imports: B5ImportService) {}

  /** Prüfbericht mit Abgleich, ohne etwas zu ändern. */
  @Post("preview")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(fileBody)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, b5ImportReportSchema)
  async preview(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile(upload) file: UploadedWorkbook,
  ): Promise<B5ImportReportDto> {
    const result = await this.imports.run(context, id, file.buffer, undefined);
    return result.ok ? toReport(result.value) : httpError(result.error);
  }

  /** Übernahme derselben Datei wie in der Vorschau (Prüfsumme). */
  @Post()
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(applyBody)
  @ApiQuery({ name: "checksum", required: true })
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, b5ImportReportSchema)
  async apply(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("checksum") checksum: string,
    @UploadedFile(upload) file: UploadedWorkbook,
    @Body() body: unknown,
  ): Promise<B5ImportReportDto> {
    if (typeof checksum !== "string" || !/^[0-9a-f]{64}$/.test(checksum)) {
      throw apiError(400, "CHECKSUM", "Die Prüfsumme aus der Vorschau fehlt.");
    }
    const result = await this.imports.run(context, id, file.buffer, {
      checksum,
      choices: choicesOf(body),
    });
    return result.ok ? toReport(result.value) : httpError(result.error);
  }
}
