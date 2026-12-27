import type { Result } from "@infralink/domain";
import {
  Controller,
  Query,
  ParseBoolPipe,
  Get,
  Post,
  UseGuards,
  Param,
  Body,
  ParseUUIDPipe,
  ParseIntPipe,
} from "@nestjs/common";
import { ApiQuery, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { handoverMeta, archiveSchema, handoverView, saveHandover } from "./handovers.schemas.ts";
import type { SaveHandover } from "./handovers.schemas.ts";
import { HandoversService } from "./handovers.service.ts";
import type { HandoverError } from "./handovers.service.ts";
const optionalUuid = new ParseUUIDPipe({ optional: true });
function unwrap<T>(result: Result<T, HandoverError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "SPS oder Übergabe nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Rolle oder SPS-Status erlaubt diese Aktion nicht.");
    case "VERSION_CONFLICT":
      throw apiError(409, code, "Stand geändert. Aktuelle Vorschau prüfen und erneut festhalten.");
    default:
      return code satisfies never;
  }
}
@ApiTags("SPS-Übergabe")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/handovers")
export class HandoversController {
  constructor(private readonly service: HandoversService) {}
  @Get()
  @ApiQuery({ name: "file", required: false, type: Boolean })
  @ApiQuery({ name: "tab", required: false, type: String })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "target", required: false, type: String })
  @ApiQuery({ name: "before", required: false, type: String })
  @ZodResponse(200, handoverView)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Query("target", optionalUuid) target: string | undefined,
    @Query("before", optionalUuid) before: string | undefined,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("file", new ParseBoolPipe({ optional: true })) file: boolean | undefined,
    @Query("tab") tab: unknown,
    @Query("q") q: unknown,
  ) {
    if (
      (q !== undefined && (typeof q !== "string" || q.length > 160)) ||
      (tab !== undefined && (typeof tab !== "string" || tab.length > 64)) ||
      (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0))
    ) {
      throw apiError(400, "INVALID_INPUT", "Suchbegriff, Blatt und Seitenzahl prüfen.");
    }
    return unwrap(
      await this.service.list(ctx, id, {
        target,
        before,
        offset: offset ?? 0,
        file: file ?? false,
        tab: tab ?? "Feldgeräte",
        q: q ?? "",
      }),
    );
  }
  @Get(":projectId/:version")
  @ZodResponse(200, archiveSchema)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    return unwrap(await this.service.history(ctx, id, projectId, version));
  }
  @Post()
  @ZodResponse(201, handoverMeta)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: saveHandover }) body: SaveHandover,
  ) {
    return handoverMeta.parse(unwrap(await this.service.save(ctx, id, body)));
  }
}
