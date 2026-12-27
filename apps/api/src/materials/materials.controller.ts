import type { Result } from "@infralink/domain";
import {
  Controller,
  Query,
  ParseBoolPipe,
  Get,
  Post,
  Put,
  UseGuards,
  Param,
  Body,
  ParseUUIDPipe,
  ParseIntPipe,
} from "@nestjs/common";
import { ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import {
  articleSchema,
  materialsView,
  materialTable,
  materialReport,
  publishArticle,
  saveMaterial,
} from "./materials.schemas.ts";
import type { PublishArticle, SaveMaterial } from "./materials.schemas.ts";
import { MaterialsService } from "./materials.service.ts";
import type { MaterialsError } from "./materials.service.ts";
function unwrap<T>(result: Result<T, MaterialsError>) {
  if (result.ok) {
    return result.value;
  }
  const code = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "Projekt, Artikelfassung oder Auszug nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Rolle oder Projektphase erlaubt diese Aktion nicht.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Artikel bereits vergeben oder Stand geändert. Bitte Freigabe und Projekt prüfen.",
      );
    case "STALE_TARGET":
      throw apiError(
        409,
        code,
        "Ein Bezug hat sich geändert. Quelle neu wählen oder Zuordnung entfernen.",
      );
    case "INVALID_REPORT":
      throw apiError(422, code, "Bitte Artikel, Mengen, Quellen und Zubehör prüfen.");
    default:
      return code satisfies never;
  }
}
@ApiTags("Materialauszug")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects/:projectId/materials")
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}
  @Get()
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "brief", required: false, type: Boolean })
  @ZodResponse(200, materialsView)
  async list(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) id: string,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("brief", new ParseBoolPipe({ optional: true })) brief: boolean | undefined,
  ) {
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) {
      throw apiError(400, "INVALID_INPUT", "Seitenzahl prüfen.");
    }
    return unwrap(await this.materials.list(ctx, id, offset ?? 0, brief ?? false));
  }
  @Get("preview")
  @ApiQuery({ name: "file", required: false, type: Boolean })
  @ApiQuery({ name: "tab", required: false, type: String })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "version", required: false, type: Number })
  @ApiQuery({ name: "before", required: false, type: Number })
  @ZodResponse(200, materialTable)
  async preview(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) id: string,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("file", new ParseBoolPipe({ optional: true })) file: boolean | undefined,
    @Query("version", new ParseIntPipe({ optional: true })) version: number | undefined,
    @Query("before", new ParseIntPipe({ optional: true })) before: number | undefined,
    @Query("tab") tab: unknown,
    @Query("q") q: unknown,
  ) {
    if (
      (q !== undefined && (typeof q !== "string" || q.length > 160)) ||
      (tab !== undefined && (typeof tab !== "string" || tab.length > 64)) ||
      (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) ||
      [version, before].some(
        (v) => v !== undefined && (!Number.isSafeInteger(v) || v < 1 || v > 2_147_483_647),
      )
    ) {
      throw apiError(400, "INVALID_INPUT", "Stand, Suche und Seitenzahl prüfen.");
    }
    return unwrap(
      await this.materials.preview(ctx, id, {
        file: file ?? false,
        offset: offset ?? 0,
        tab: typeof tab === "string" ? tab : "Material",
        q: typeof q === "string" ? q : "",
        version,
        before,
      }),
    );
  }
  @Get("history/:version")
  @ZodResponse(200, materialReport)
  async history(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) id: string,
    @Param("version", ParseIntPipe) version: number,
  ) {
    return unwrap(await this.materials.history(ctx, id, version));
  }
  @Post("articles")
  @ZodResponse(201, articleSchema)
  async publish(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) id: string,
    @Body({ schema: publishArticle }) body: PublishArticle,
  ) {
    return unwrap(await this.materials.publish(ctx, id, body));
  }
  @Put()
  @ZodResponse(200, materialReport)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("projectId", ParseUUIDPipe) id: string,
    @Body({ schema: saveMaterial }) body: SaveMaterial,
  ) {
    return unwrap(await this.materials.save(ctx, id, body));
  }
}
