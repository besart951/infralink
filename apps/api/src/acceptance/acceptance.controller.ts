import type { Result } from "@infralink/domain";
import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Param,
  Query,
  ParseIntPipe,
  ParseUUIDPipe,
  Header,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags, ApiQuery } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import { TenantGuard, CurrentTenant } from "../tenancy/tenant-context.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { AcceptanceService } from "./acceptance.service.ts";
import type { AcceptanceError } from "./acceptance.service.ts";
import {
  acceptanceView,
  acceptanceFilter,
  submitAcceptance,
  acceptanceSaved,
} from "./acceptance.schemas.ts";
import type { AcceptanceInput } from "./acceptance.schemas.ts";

const errors = {
  NOT_FOUND: [404, "SPS, Übergabe oder Mangel nicht verfügbar."],
  FORBIDDEN: [403, "Diese Entscheidung ist für das Konto nicht freigegeben."],
  VERSION_CONFLICT: [
    409,
    "Die Prüfbasis hat sich geändert. Aktuellen Stand vergleichen und Entscheidung erneut prüfen.",
  ],
  INVALID_CRITERIA: [422, "Für jede gewählte Prüfart braucht es mindestens einen Prüfpunkt."],
  INVALID_DECISION: [422, "Diese Entscheidung ist für den aktuellen Mangel nicht zulässig."],
  RETEST: [422, "Vor dem Abschluss braucht es eine Einstufung und eine bestandene Nachprüfung."],
  RESPONSIBLE: [422, "Das gewählte Konto hat keinen Bearbeitungszugriff."],
  TRACKING: [
    422,
    "Für die offene Restarbeit nach Abnahme sind eine Frist und ein zuständiges Konto erforderlich.",
  ],
  DOWNGRADE: [422, "Die Einstufung eines offenen Mangels lässt sich nur verschärfen."],
  INCOMPLETE: [409, "Die Prüfbasis ist unvollständig. Übergabe und Protokoll prüfen."],
} as const satisfies Record<AcceptanceError, readonly [number, string]>;
function unwrap<T>(result: Result<T, AcceptanceError>) {
  if (result.ok) {
    return result.value;
  }
  const [status, message] = errors[result.error];
  throw apiError(status, result.error, message);
}

@ApiTags("Mängel und Abnahme")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("controllers/:controllerId/acceptance")
export class AcceptanceController {
  constructor(private readonly service: AcceptanceService) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "filter", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ApiQuery({ name: "sourceId", required: false, type: String })
  @ZodResponse(200, acceptanceView)
  async read(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("q") q: unknown,
    @Query("filter") filter: unknown,
    @Query("sourceId") sourceId: unknown,
  ) {
    const parsed = acceptanceFilter.safeParse({ offset, q, filter, sourceId });
    if (!parsed.success) {
      throw apiError(400, "INVALID_INPUT", "Auswahl und Prüfbasis prüfen.");
    }
    return unwrap(await this.service.read(ctx, id, parsed.data));
  }
  @Post()
  @ZodResponse(201, acceptanceSaved)
  async save(
    @CurrentTenant() ctx: TenantContext,
    @Param("controllerId", ParseUUIDPipe) id: string,
    @Body({ schema: submitAcceptance }) input: AcceptanceInput,
  ) {
    return unwrap(await this.service.save(ctx, id, input));
  }
}
