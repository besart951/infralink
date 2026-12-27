import type { Result } from "@infralink/domain";
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { labelList, publishLabel, publishedLabel } from "./label.schemas.ts";
import type { PublishLabel } from "./label.schemas.ts";
import { LabelService } from "./label.service.ts";
import type { LabelError } from "./label.service.ts";

function unwrap<T>(result: Result<T, LabelError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "Gerät oder Profil nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Nur die Katalogverwaltung darf Profile freigeben.");
    case "STALE_PREVIEW":
      throw apiError(
        409,
        code,
        "Das Gerät oder Projekt hat sich geändert. Bitte die Vorschau neu prüfen.",
      );
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Dieses Profil hat bereits eine Freigabe. Bitte die letzte Fassung öffnen.",
      );
    case "INCOMPLETE":
      throw apiError(422, code, "Die Beschriftung ist leer oder ein Pflichtwert fehlt.");
    default:
      return code satisfies never;
  }
}
@ApiTags("Beschriftungen")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/label-profiles")
export class LabelController {
  constructor(private readonly labels: LabelService) {}
  @Get()
  @ZodResponse(200, labelList)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.labels.list(ctx, id));
  }
  @Post()
  @ZodResponse(201, publishedLabel)
  async publish(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: publishLabel }) body: PublishLabel,
  ) {
    return unwrap(await this.labels.publish(ctx, id, body));
  }
}
