import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  DefaultValuePipe,
  Query,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiQuery, ApiConsumes, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import type { Result } from "@infralink/domain";
import type { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { GmsService } from "./gms.service.ts";
import type { GmsError } from "./gms.service.ts";
import { parseExtract } from "./parse-extract.ts";
import {
  comparisonDecision,
  gmsExtract,
  gmsHistory,
  gmsPreview,
  gmsReceipt,
  reviewFields,
  submitFields,
} from "./gms.schemas.ts";

const upload = FileInterceptor("file", {
  limits: { files: 1, fields: 1, fieldSize: 8192, fileSize: 16 * 1024 * 1024 },
});
type FileInput = { buffer: Buffer } | undefined;
function scope(ctx: TenantContext, controllerId: string, deliveryVersion: number) {
  if (
    !Number.isSafeInteger(deliveryVersion) ||
    deliveryVersion < 1 ||
    deliveryVersion > 2_147_483_647
  ) {
    throw apiError(400, "INVALID_INPUT", "Bitte eine gültige Liefernummer wählen.");
  }
  return { tenantId: ctx.tenantId, controllerId, deliveryVersion };
}
function capture(file: FileInput) {
  if (!file?.buffer?.length) {
    throw apiError(422, "FILE_REQUIRED", "Bitte einen JSON-Auszug bis 16 MB wählen.");
  }
  return {
    extract: parseExtract(
      gmsExtract,
      file.buffer,
      "GMS-Auszug prüfen. Pro Objekt sind Name, Typ, Instanz, Einheit und Zustandsliste erforderlich.",
    ),
    checksum: createHash("sha256").update(file.buffer).digest("hex"),
  };
}
function unwrap<T>(result: Result<T, GmsError>) {
  if (result.ok) {
    return result.value;
  }
  const reason = result.error;
  switch (reason) {
    case "NOT_FOUND":
      throw apiError(404, reason, "Controller oder Lieferung nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(
        403,
        reason,
        "Nur die Bauherrschaft darf den GMS-Auszug prüfen und den Nachweis erfassen.",
      );
    case "NOT_RELEASED":
      throw apiError(409, reason, "Zuerst die EDE-Lieferung freigeben.");
    case "DEVICE_MISMATCH":
      throw apiError(
        422,
        reason,
        "Controller oder Device Instance passt nicht zur freigegebenen Lieferung.",
      );
    case "INVALID_SOURCE":
      throw apiError(409, reason, "Der Sollstand enthält keine eindeutigen Objekte.");
    case "INVALID_TARGET":
      throw apiError(
        422,
        reason,
        "Doppelte Namen oder Instanzen im GMS-Auszug. Bitte den Auszug prüfen.",
      );
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        reason,
        "Datei, Prüfstand oder Verlauf geändert. Bitte erneut vergleichen.",
      );
    default:
      return reason satisfies never;
  }
}

@ApiTags("GMS-Rückvergleich")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:id/ede/:version/gms")
export class GmsController {
  constructor(private readonly service: GmsService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  @ZodResponse(200, gmsHistory)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    return unwrap(await this.service.history(ctx, scope(ctx, id, version)));
  }
  @Post("preview")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(upload)
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "offset", type: Number, required: false })
  @ZodResponse(200, gmsPreview)
  async preview(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
    @UploadedFile() file: FileInput,
    @Body({ schema: reviewFields }) _fields: z.infer<typeof reviewFields>,
    @Query("offset", new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    if (offset < 0 || offset > 2_147_483_547) {
      throw apiError(400, "INVALID_INPUT", "Bitte eine gültige Seite wählen.");
    }
    return unwrap(await this.service.preview(ctx, scope(ctx, id, version), capture(file), offset));
  }
  @Post()
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(upload)
  @Header("Cache-Control", "no-store")
  @ZodResponse(201, gmsReceipt)
  async record(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
    @UploadedFile() file: FileInput,
    @Body({ schema: submitFields }) fields: z.infer<typeof submitFields>,
  ) {
    const decision = parseExtract(
      comparisonDecision,
      fields.decision,
      "Bitte die Verweiskennung und die Bestätigung des Nachweises prüfen.",
    );
    return unwrap(await this.service.record(ctx, scope(ctx, id, version), capture(file), decision));
  }
}
