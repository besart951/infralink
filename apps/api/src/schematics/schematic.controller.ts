import type { Result } from "@infralink/domain";
import { PLAN_LIMITS } from "@infralink/domain";
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  ParseBoolPipe,
  ParseIntPipe,
  Query,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiConsumes,
  ApiCookieAuth,
  ApiOkResponse,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { fieldDeviceHttpError } from "../devices/field-device-http.ts";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import {
  activationBody,
  resolveBody,
  confirmBody,
  confirmedSchema,
  detailSchema,
  portfolioSchema,
  deviceSitesSchema,
  uploadBody,
  historySchema,
  listSchema,
  saveBody,
  unlinkBody,
  savedSchema,
} from "./schematic.schemas.ts";
import type {
  ActivationBody,
  ResolveBody,
  ConfirmBody,
  SaveBody,
  UnlinkBody,
  UploadBody,
} from "./schematic.schemas.ts";
import { SchematicService } from "./schematic.service.ts";
import type { PlanFailure } from "./schematic.service.ts";

function unwrap<T>(result: Result<T, PlanFailure>) {
  if (result.ok) {
    return result.value;
  }
  if (result.error.code === "DEVICE") {
    return fieldDeviceHttpError(result.error.error);
  }
  const { code } = result.error;
  switch (code) {
    case "NOT_FOUND":
      throw apiError(404, code, "Projekt oder Plan nicht verfügbar.");
    case "FORBIDDEN":
      throw apiError(403, code, "Sie dürfen dieses Projekt nur lesen.");
    case "DUPLICATE_INDEX":
      throw apiError(409, code, "Dieser Index ist in der Planreihe bereits vergeben.");
    case "ARCHIVED":
      throw apiError(409, code, "Diese Planrevision ist archiviert und schreibgeschützt.");
    case "REVIEW_REQUIRED":
      throw apiError(
        422,
        code,
        "Bitte Fundstellen, Auswahl und offene Konflikte im Vergleich prüfen.",
      );
    case "PDF_BUSY":
      throw apiError(
        503,
        code,
        "Die PDF-Prüfung ist ausgelastet. Bitte kurz warten und erneut versuchen.",
      );
    case "INVALID_PLAN":
      throw apiError(
        422,
        code,
        "Bitte ein gültiges, unverschlüsseltes PDF mit passenden Seiten wählen.",
      );
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        code,
        "Der Plan wurde zwischenzeitlich geändert. Bitte den aktuellen Stand prüfen.",
      );
    case "SOURCE_CHANGED":
      throw apiError(
        422,
        code,
        "Die ursprüngliche Fundstelle und die Anzahl Seiten müssen erhalten bleiben.",
      );
    case "NOT_RELEASED":
      throw apiError(
        422,
        code,
        "Für die Übernahme braucht es eine freigegebene Vorlage und eine aktive B4-Kombination.",
      );
    case "STALE_PREVIEW":
      throw apiError(
        409,
        code,
        "Gerät oder Vorlage wurde geändert. Bitte die aktuelle Vorschau prüfen.",
      );
    case "LINKED":
      throw apiError(409, code, "Diese Position ist bereits mit einem Gerät verknüpft.");
    default:
      return code satisfies never;
  }
}
@ApiTags("Prinzipschemata")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects/:projectId/schematics")
export class SchematicController {
  constructor(private readonly plans: SchematicService) {}

  @Get()
  @ZodResponse(200, listSchema)
  async list(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
  ) {
    return unwrap(await this.plans.list(context, projectId));
  }

  @Post()
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: PLAN_LIMITS.bytes, fieldSize: 2 * 1024 * 1024, files: 1, fields: 2 },
    }),
  )
  @ZodResponse(201, savedSchema)
  async create(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body({ schema: uploadBody }) body: UploadBody,
  ) {
    if (!file || !/^.+\.pdf$/i.test(file.originalname) || file.originalname.length > 255) {
      throw apiError(422, "FILE_REQUIRED", "Bitte ein PDF bis 20 MB wählen.");
    }
    const decoded = Buffer.from(file.originalname, "latin1").toString("utf8");
    const name = decoded.includes("\ufffd") ? file.originalname : decoded;
    return unwrap(
      await this.plans.create(context, projectId, name, file.buffer, body.drawing, body.revision),
    );
  }

  @Get("overview")
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "issues", required: false, type: Boolean })
  @ZodResponse(200, portfolioSchema)
  @Header("Cache-Control", "private, no-store")
  async overview(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Query("offset", new ParseIntPipe({ optional: true })) offset?: number,
    @Query("issues", new ParseBoolPipe({ optional: true })) issues?: boolean,
  ) {
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) {
      throw apiError(400, "CURSOR", "Ungültige Startposition.");
    }
    return portfolioSchema.parse(
      unwrap(await this.plans.overview(context, projectId, offset ?? 0, issues ?? false)),
    );
  }

  @Get(":id")
  @ZodResponse(200, detailSchema)
  async get(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return detailSchema.parse(unwrap(await this.plans.get(context, projectId, id)));
  }

  @Get(":id/history")
  @ApiQuery({ name: "before", type: Number, required: false })
  @ZodResponse(200, historySchema)
  @Header("Cache-Control", "private, no-store")
  async history(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("before", new ParseIntPipe({ optional: true })) before: number | undefined,
  ) {
    if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) {
      throw apiError(400, "CURSOR", "Ungültige Position im Änderungsverlauf.");
    }
    return historySchema.parse(unwrap(await this.plans.history(context, projectId, id, before)));
  }

  @Get(":id/file")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @ApiProduces("application/octet-stream")
  @ApiOkResponse({ schema: { type: "string", format: "binary" } })
  async file(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const bytes = unwrap(await this.plans.file(context, projectId, id));
    return new StreamableFile(bytes, {
      type: "application/octet-stream",
      disposition: "attachment",
      length: bytes.length,
    });
  }

  @Post(":id/activate")
  @HttpCode(200)
  @ZodResponse(200, savedSchema)
  async activate(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: activationBody }) body: ActivationBody,
  ) {
    return unwrap(await this.plans.activate(context, projectId, id, body));
  }
  @Post(":id/resolve")
  @HttpCode(200)
  @ZodResponse(200, savedSchema)
  async resolve(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: resolveBody }) body: ResolveBody,
  ) {
    return unwrap(await this.plans.resolve(context, projectId, id, body));
  }
  @Post(":id/confirm")
  @ZodResponse(201, confirmedSchema)
  async confirm(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: confirmBody }) body: ConfirmBody,
  ) {
    return unwrap(await this.plans.confirm(context, projectId, id, body));
  }

  @Post(":id/unlink")
  @HttpCode(200)
  @ZodResponse(200, savedSchema)
  async unlink(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: unlinkBody }) body: UnlinkBody,
  ) {
    return unwrap(await this.plans.unlink(context, projectId, id, body));
  }

  @Put(":id")
  @ZodResponse(200, savedSchema)
  async save(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: saveBody }) body: SaveBody,
  ) {
    return unwrap(await this.plans.save(context, projectId, id, body));
  }
}

@ApiTags("Prinzipschemata")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("field-devices/:deviceId/schematics")
export class DeviceSiteController {
  constructor(private readonly plans: SchematicService) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ZodResponse(200, deviceSitesSchema)
  async list(
    @CurrentTenant() context: TenantContext,
    @Param("deviceId", ParseUUIDPipe) deviceId: string,
  ) {
    return deviceSitesSchema.parse(await this.plans.sites(context, deviceId));
  }
}
