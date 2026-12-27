import type { Result } from "@infralink/domain";
import {
  Controller,
  Get,
  Post,
  Put,
  UseGuards,
  Param,
  Body,
  ParseUUIDPipe,
  ParseIntPipe,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import {
  blockSchema,
  functionView,
  reportSchema,
  publishBlock,
  saveReport,
} from "./functions.schemas.ts";
import type { PublishBlock, SaveReport } from "./functions.schemas.ts";
import { FunctionsService } from "./functions.service.ts";
import type { FunctionsError } from "./functions.service.ts";
function unwrap<T>(result: Result<T, FunctionsError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "SPS, Freigabe oder Beschrieb nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Rolle oder SPS-Status erlaubt diese Aktion nicht.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Name bereits vergeben oder Stand geändert. Bitte Freigabe und Projekt prüfen.",
      );
    case "STALE_TARGET":
      throw apiError(409, code, "Der Gerätebezug hat sich geändert. Erneut bestätigen oder lösen.");
    case "INVALID_REPORT":
      throw apiError(422, code, "Bitte die Angaben der gewählten Bausteine prüfen.");
    default:
      return code satisfies never;
  }
}
@ApiTags("Funktionsbeschrieb")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/functions")
export class FunctionsController {
  constructor(private readonly functions: FunctionsService) {}
  @Get()
  @ZodResponse(200, functionView)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.functions.list(ctx, id));
  }
  @Get("history/:version")
  @ZodResponse(200, reportSchema)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    return unwrap(await this.functions.history(ctx, id, version));
  }
  @Post("blocks")
  @ZodResponse(201, blockSchema)
  async publish(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: publishBlock }) body: PublishBlock,
  ) {
    return unwrap(await this.functions.publish(ctx, id, body));
  }
  @Put()
  @ZodResponse(200, reportSchema)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: saveReport }) body: SaveReport,
  ) {
    return unwrap(await this.functions.save(ctx, id, body));
  }
}
