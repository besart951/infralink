import type { Result } from "@infralink/domain";
import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  ParseUUIDPipe,
  Body,
  UseGuards,
  Header,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiCookieAuth, ApiTags, ApiBody, ApiConsumes } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import {
  priceImport,
  bookView,
  costingView,
  costView,
  offerView,
  publishPrices,
  releaseOffer,
  saveCost,
} from "./costing.schemas.ts";
import type { PublishPrices, ReleaseOffer, SaveCost } from "./costing.schemas.ts";
import { CostingService } from "./costing.service.ts";
import type { CostError } from "./costing.service.ts";
function unwrap<T>(result: Result<T, CostError>) {
  if (result.ok) {
    return result.value;
  }
  const e = result.error;
  if (typeof e !== "string") {
    throw apiError(422, "INVALID_PRICE_LIST", e.problem);
  }
  switch (e) {
    case "NOT_FOUND":
      throw apiError(404, e, "Projekt oder Stand nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, e, "Projektrolle oder Phase erlaubt diese Aktion nicht.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        e,
        "Firma, Mengen oder Version geändert oder bereits freigegeben. Aktuellen Stand prüfen.",
      );
    case "INVALID_ESTIMATE":
      throw apiError(422, e, "Modus, Mengen und Grundlage der Kalkulation prüfen.");
    case "INCOMPLETE":
      throw apiError(422, e, "Offene Positionen vor der Freigabe klären.");
    default:
      return e satisfies never;
  }
}
@ApiTags("Firmenkalkulation")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects/:projectId/costing")
export class CostingController {
  constructor(private readonly service: CostingService) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, costingView)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
  ) {
    return unwrap(await this.service.list(ctx, project));
  }
  @Get("prices/:id")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, bookView)
  async book(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.service.book(ctx, project, id));
  }
  @Get("estimates/:id")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, costView)
  async estimate(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.service.estimate(ctx, project, id));
  }
  @Get("offers/:id")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, offerView)
  async offer(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return unwrap(await this.service.offer(ctx, project, id));
  }
  @Post("prices/preview")
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 16 * 1024 * 1024, files: 1, fields: 0 } }),
  )
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(201, priceImport)
  async preview(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @UploadedFile() file?: { buffer: Buffer; originalname: string },
  ) {
    if (!file?.buffer.length || !file.originalname.toLowerCase().endsWith(".xlsx")) {
      throw apiError(400, "INVALID_PRICE_LIST", "Eine XLSX-Datei auswählen.");
    }
    return unwrap(await this.service.preview(ctx, project, file.buffer));
  }
  @Post("prices")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(201, bookView)
  async publish(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Body({ schema: publishPrices }) body: PublishPrices,
  ) {
    return unwrap(await this.service.publish(ctx, project, body));
  }
  @Put()
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, costView)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Body({ schema: saveCost }) body: SaveCost,
  ) {
    return unwrap(await this.service.save(ctx, project, body));
  }
  @Post("offers")
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(201, offerView)
  async release(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) project: string,
    @Body({ schema: releaseOffer }) body: ReleaseOffer,
  ) {
    return unwrap(await this.service.release(ctx, project, body));
  }
}
