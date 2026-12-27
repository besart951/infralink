import type { Result } from "@infralink/domain";
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { hardwareView, hardwareHistory, saveHardware } from "./hardware.schemas.ts";
import type { SaveHardware } from "./hardware.schemas.ts";
import { HardwareService } from "./hardware.service.ts";
import type { HardwareError } from "./hardware.service.ts";

function unwrap<T>(result: Result<T, HardwareError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "SPS oder Belegungsstand nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Rolle oder SPS-Status erlaubt diese Aktion nicht.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Die Belegung oder der Bedarf hat sich geändert. Aktuellen Stand prüfen.",
      );
    case "INVALID_WIRING":
      throw apiError(
        422,
        code,
        "Belegung ungültig. Bitte Steckplätze, Kanäle und ausgewählte Hardwarepunkte prüfen.",
      );
    default:
      return code satisfies never;
  }
}
@ApiTags("Kanalbelegung")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/hardware")
export class HardwareController {
  constructor(private readonly hardware: HardwareService) {}
  @Get()
  @ZodResponse(200, hardwareView)
  async read(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.hardware.read(ctx, id));
  }
  @Get("history")
  @ZodResponse(200, hardwareHistory)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.hardware.history(ctx, id));
  }
  @Get("history/:version")
  @ZodResponse(200, hardwareView)
  async revision(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    return unwrap(await this.hardware.read(ctx, id, version));
  }
  @Put()
  @ZodResponse(200, hardwareView)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: saveHardware }) body: SaveHardware,
  ) {
    return unwrap(await this.hardware.save(ctx, id, body));
  }
}
