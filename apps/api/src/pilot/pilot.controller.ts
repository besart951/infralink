import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { PILOT_PROBLEMS as messages } from "@infralink/domain";
import type { Result } from "@infralink/domain";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { PilotService } from "./pilot.service.ts";
import type { PilotError } from "./pilot.service.ts";
import { journalSchema, entrySchema, appendSchema } from "./pilot.schemas.ts";
import type { PilotRequest } from "./pilot.schemas.ts";

function unwrap<T>(result: Result<T, PilotError>) {
  if (result.ok) {
    return result.value;
  }
  const reason = result.error;
  switch (reason) {
    case "NOT_FOUND":
      throw apiError(404, reason, "Projekt nicht gefunden.");
    case "FORBIDDEN":
      throw apiError(403, reason, "Nur die Bauherrschaft darf das Pilotprotokoll führen.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        reason,
        "Der Lauf hat einen neueren Stand. Bitte Einträge prüfen oder eine andere Kennung wählen.",
      );
    case "PROJECT_CLOSED":
      throw apiError(409, reason, "Das Projekt ist abgeschlossen. Das Protokoll bleibt lesbar.");
    case "TARGET_CHANGED":
      throw apiError(
        409,
        reason,
        "Die Zuordnung von Schrank und SPS hat sich geändert. Bitte neu laden und bei geänderter Grundlage einen neuen Auftrag anlegen.",
      );
    default:
      throw apiError(422, reason, messages[reason]);
  }
}
@ApiTags("Pilotprotokoll")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects/:id/pilots")
export class PilotController {
  constructor(private readonly service: PilotService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  @ZodResponse(200, journalSchema)
  async read(@CurrentTenant() ctx: TenantContext, @Param("id", ParseUUIDPipe) id: string) {
    return unwrap(await this.service.read(ctx, id));
  }
  @Post()
  @Header("Cache-Control", "no-store")
  @ZodResponse(201, entrySchema)
  async append(
    @CurrentTenant() ctx: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: appendSchema }) body: PilotRequest,
  ) {
    return unwrap(await this.service.append(ctx, id, body));
  }
}
