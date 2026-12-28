import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse, ApiProduces, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Result } from "@infralink/domain";
import type { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { DeliveriesService } from "./deliveries.service.ts";
import type { DeliveryError } from "./deliveries.service.ts";
import {
  prepareDelivery,
  approveDelivery,
  deliveriesOverview,
  deliveryDetails,
  deliveryHeader,
} from "./deliveries.schemas.ts";

function unwrap<T>(result: Result<T, DeliveryError>) {
  if (result.ok) {
    return result.value;
  }
  const reason = result.error;
  if (typeof reason !== "string") {
    throw apiError(422, reason.code, reason.message);
  }
  switch (reason) {
    case "NOT_FOUND":
      throw apiError(404, reason, "Controller oder Lieferung nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(
        403,
        reason,
        "Die Rolle oder der aktuelle SPS-Status erlaubt diese Aktion nicht.",
      );
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        reason,
        "Die Liste oder die Prüfsumme hat sich geändert. Bitte die Lieferung erneut öffnen.",
      );
    case "CORRUPT_ARCHIVE":
      throw apiError(
        409,
        reason,
        "Das Archiv stimmt nicht mit der gespeicherten Prüfsumme überein. Bitte die Ablage prüfen.",
      );
    default:
      return reason satisfies never;
  }
}
function numberOf(version: number) {
  if (!Number.isSafeInteger(version) || version < 1 || version > 2_147_483_647) {
    throw apiError(400, "INVALID_INPUT", "Bitte eine gültige Liefernummer wählen.");
  }
  return version;
}

@ApiTags("EDE-Lieferungen")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:id/ede")
export class DeliveriesController {
  constructor(private readonly service: DeliveriesService) {}
  @Get()
  @ZodResponse(200, deliveriesOverview)
  async list(@CurrentTenant() ctx: TenantContext, @Param("id", ParseUUIDPipe) id: string) {
    return unwrap(await this.service.overview(ctx, id));
  }
  @Post()
  @ZodResponse(201, deliveryHeader)
  async prepare(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: prepareDelivery }) body: z.infer<typeof prepareDelivery>,
  ) {
    return unwrap(await this.service.prepare(ctx, id, body.previous));
  }
  @Get(":version")
  @ApiQuery({ name: "offset", type: Number, required: false })
  @ApiQuery({ name: "limit", type: Number, required: false })
  @ZodResponse(200, deliveryDetails)
  async details(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
    @Query("offset", new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query("limit", new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    if (offset < 0 || offset > 2_147_483_547 || limit < 1 || limit > 100) {
      throw apiError(400, "INVALID_INPUT", "Seitenanfang und Anzahl von 1 bis 100 prüfen.");
    }
    return unwrap(await this.service.details(ctx, id, numberOf(version), offset, limit));
  }
  @Get(":version/file")
  @Header("Cache-Control", "private, no-store")
  @ApiProduces("application/zip")
  @ApiOkResponse({ schema: { type: "string", format: "binary" } })
  async download(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    const file = unwrap(await this.service.file(ctx, id, numberOf(version)));
    return new StreamableFile(file.content, {
      type: "application/zip",
      length: file.content.length,
      disposition: 'attachment; filename="' + file.name + '"',
    });
  }
  @Post(":version/release")
  @ZodResponse(201, deliveryHeader)
  async approve(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
    @Body({ schema: approveDelivery }) body: z.infer<typeof approveDelivery>,
  ) {
    return unwrap(await this.service.approve(ctx, id, numberOf(version), body.checksum));
  }
}
