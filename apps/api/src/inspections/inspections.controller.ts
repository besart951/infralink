import type { Result } from "@infralink/domain";
import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Param,
  Query,
  ParseBoolPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Header,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags, ApiQuery } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { TenantGuard, CurrentTenant } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { InspectionsService } from "./inspections.service.ts";
import type { InspectionError } from "./inspections.service.ts";
import {
  inspectionView,
  inspectionFilter,
  proof,
  saveInspection,
  inspectionMeta,
  inspectionSources,
} from "./inspections.schemas.ts";
import type { SaveInspection } from "./inspections.schemas.ts";
function unwrap<T>(result: Result<T, InspectionError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "SPS, Übergabe oder Prüfstand nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Für diese Prüfung fehlt die Berechtigung.");
    case "INVALID_INPUT":
      throw apiError(400, code, "Prüfpunkt und Angaben prüfen.");
    case "INVALID_PHOTO":
      throw apiError(400, code, "Prüffoto nicht lesbar oder zu gross.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Ein Prüfpunkt hat sich geändert. Ergebnisse vergleichen und erneut speichern.",
      );
    default:
      return code satisfies never;
  }
}
@ApiTags("Inbetriebnahme")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/inspections")
export class InspectionsController {
  constructor(private readonly service: InspectionsService) {}
  @Get()
  @ZodResponse(200, inspectionSources)
  async sources(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.service.sources(ctx, id));
  }
  @Get(":handoverId")
  @Header("Cache-Control", "private, no-store")
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "kind", required: false, type: String })
  @ApiQuery({ name: "state", required: false, type: String })
  @ApiQuery({ name: "version", required: false, type: Number })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "watch", required: false, type: String })
  @ApiQuery({ name: "file", required: false, type: Boolean })
  @ZodResponse(200, inspectionView)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("handoverId", ParseUUIDPipe) source: string,
    @Query("version", new ParseIntPipe({ optional: true })) version: number | undefined,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("file", new ParseBoolPipe({ optional: true })) file: boolean | undefined,
    @Query("q") q: unknown,
    @Query("kind") kind: unknown,
    @Query("state") state: unknown,
    @Query("watch") watch: unknown,
  ) {
    const parsed = inspectionFilter.safeParse({ version, offset, q, file, watch, kind, state });
    if (!parsed.success) {
      throw apiError(400, "INVALID_INPUT", "Filter und Prüfstand prüfen.");
    }
    return unwrap(await this.service.list(ctx, id, source, parsed.data));
  }
  @Post(":handoverId")
  @ZodResponse(201, inspectionMeta)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("handoverId", ParseUUIDPipe) source: string,
    @Body({ schema: saveInspection }) input: SaveInspection,
  ) {
    return unwrap(await this.service.save(ctx, id, source, input));
  }
  @Get(":handoverId/photos/:photoId")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, proof)
  async photo(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("handoverId", ParseUUIDPipe) source: string,
    @Param("photoId", ParseUUIDPipe) photoId: string,
  ) {
    return unwrap(await this.service.photo(ctx, id, source, photoId));
  }
}
