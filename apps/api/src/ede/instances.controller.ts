import { createHash } from "node:crypto";
import type { Result } from "@infralink/domain";
import {
  Body,
  Controller,
  Get,
  Post,
  HttpCode,
  Param,
  ParseUUIDPipe,
  ParseIntPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiConsumes, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { parseExtract } from "./parse-extract.ts";
import { InstancesService } from "./instances.service.ts";
import type { InstanceError } from "./instances.service.ts";
import {
  sourceSchema,
  decisionSchema,
  extractSchema,
  instanceView,
  importResult,
  instanceSummary,
  instanceHistory,
} from "./instances.schemas.ts";

function unwrap<T>(result: Result<T, InstanceError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "Controller oder Übernahme nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Rolle oder SPS-Status erlaubt diesen Abgleich nicht.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Auszug oder SPS-Stand geändert. Bitte die Vorschau neu erstellen.",
      );
    case "LOCKED":
      throw apiError(
        423,
        code,
        "Mindestens ein Feldgerät wird gerade bearbeitet. Bitte später erneut versuchen.",
      );
    case "NO_MATCH":
      throw apiError(422, code, "Keine eindeutigen Zeilen für die Sammelübernahme.");
    case "INVALID_CHOICE":
      throw apiError(
        422,
        code,
        "Position, vollständigen Zielnamen und Begründung prüfen. Typ und belegte Nummern bleiben geschützt.",
      );
    default:
      return code satisfies never;
  }
}

const upload = FileInterceptor("file", {
  limits: { files: 1, fields: 2, fieldSize: 8192, fileSize: 16 * 1024 * 1024 },
});
const form = {
  file: { type: "string" as const, format: "binary" },
  source: {
    type: "string" as const,
    description: "JSON mit kind (sps oder engineering), revision und confirmed=true",
  },
};
// Multer trennt die Datei vor der Standard-Schema-Prüfung von den Textfeldern (FA-801).
const previewFields = z.strictObject({ source: z.string() }).meta({
  properties: form,
  required: ["file", "source"],
});
const applyFields = previewFields.extend({ decision: z.string() }).meta({
  properties: {
    ...form,
    decision: {
      type: "string",
      description:
        "JSON mit fingerprint und choice (bulk oder single mit position, targetName, reason)",
    },
  },
  required: ["file", "source", "decision"],
});
type Upload = { buffer: Buffer } | undefined;

function read(file: Upload, source: string) {
  if (!file?.buffer?.length) {
    throw apiError(422, "FILE_REQUIRED", "Bitte einen JSON-Auszug bis 16 MB wählen.");
  }
  return {
    source: parseExtract(
      sourceSchema,
      source,
      "Bitte Quelle und Stand angeben und die programmierten Instanzen bestätigen.",
    ),
    extract: parseExtract(
      extractSchema,
      file.buffer,
      "Ungültiger SPS-Auszug. UTF-8-JSON mit Controller, Device Instance und den vollständigen Objektangaben prüfen.",
    ),
    checksum: createHash("sha256").update(file.buffer).digest("hex"),
  };
}
@ApiTags("Bestandsabgleich")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:id/instances")
export class InstancesController {
  constructor(private readonly service: InstancesService) {}
  @Get()
  @ZodResponse(200, instanceSummary)
  async summary(@CurrentTenant() ctx: TenantContext, @Param("id", ParseUUIDPipe) id: string) {
    return unwrap(await this.service.summary(ctx, id));
  }

  @Get(":version")
  @ZodResponse(200, instanceHistory)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    if (!Number.isInteger(version) || version <= 0 || version > 2_147_483_647) {
      throw apiError(400, "INVALID_INPUT", "Ungültige Version.");
    }
    return unwrap(await this.service.history(ctx, id, version));
  }

  @Post("preview")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(upload)
  @ZodResponse(200, instanceView)
  async preview(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: Upload,
    @Body({ schema: previewFields }) fields: z.infer<typeof previewFields>,
  ) {
    return unwrap(await this.service.preview(ctx, id, read(file, fields.source)));
  }

  @Post("apply")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(upload)
  @ZodResponse(201, importResult)
  async apply(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: Upload,
    @Body({ schema: applyFields }) fields: z.infer<typeof applyFields>,
  ) {
    const decision = parseExtract(
      decisionSchema,
      fields.decision,
      "Entscheid aus der Vorschau, Zielname und Begründung prüfen.",
    );
    return unwrap(await this.service.apply(ctx, id, read(file, fields.source), decision));
  }
}
