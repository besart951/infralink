import type { SnapshotObject } from "@infralink/domain";
import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { toTemplate } from "../project-templates/project-template.dto.ts";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { CommentRow, CommentView, RevisionSummary } from "./review.repository.ts";
import {
  actionBody,
  actionResultSchema,
  commentBody,
  commentListSchema,
  commentResultSchema,
  commentStatusBody,
  comparisonSchema,
  confirmBody,
  confirmResultSchema,
  csvExportSchema,
  deviationPageSchema,
  historySchema,
  reviewStateSchema,
  revisionListSchema,
} from "./review.schemas.ts";
import type { ActionBody, CommentBody, CommentStatusBody, ConfirmBody } from "./review.schemas.ts";
import { ReviewService } from "./review.service.ts";
import type { History, HistoryTarget, ReviewError } from "./review.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: ReviewError): never {
  switch (error.code) {
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "FORBIDDEN":
      throw apiError(
        403,
        "FORBIDDEN",
        "Diese Aktion ist Ihrer Rolle im aktuellen Status nicht erlaubt (Pflichtenheft 2.3, 2.4).",
      );
    case "INVALID_TRANSITION":
      throw apiError(
        409,
        "INVALID_TRANSITION",
        "Dieser Übergang ist im aktuellen Status nicht möglich (FA-701).",
      );
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        "VERSION_CONFLICT",
        "Der Stand wurde inzwischen geändert. Bitte neu laden.",
      );
    case "ACCEPTANCE_BLOCKED":
      throw apiError(422, error.code, "Abnahme gesperrt. " + error.reason);
    case "RULES":
      throw apiError(
        422,
        "RULES",
        `Einreichen nicht möglich: ${error.findings.length} blockierende Prüffehler (FA-702).`,
        error.findings,
      );
    case "UNKNOWN_DEVIATION":
      throw apiError(
        409,
        "UNKNOWN_DEVIATION",
        "Diese Abweichung gibt es nicht mehr. Bitte neu laden.",
      );
    default:
      return error satisfies never;
  }
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: ReviewError },
): T {
  return result.ok ? result.value : httpError(result.error);
}

function toRevision(row: RevisionSummary): Dto<typeof revisionListSchema>[number] {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    objectCount: row.objectCount,
    b5Exportable: row.b5Exportable,
  };
}

function toComment(row: CommentView): Dto<typeof commentListSchema>[number] {
  return {
    id: row.id,
    controllerId: row.controllerId,
    fieldDeviceId: row.fieldDeviceId,
    bacnetObjectId: row.bacnetObjectId,
    targetName: row.targetName,
    text: row.text,
    status: row.status,
    authorName: row.authorName,
    createdAt: row.createdAt.toISOString(),
    resolvedByName: row.resolvedByName,
    resolvedAt: row.resolvedAt === null ? null : row.resolvedAt.toISOString(),
    version: row.version,
  };
}

function toCommentResult(row: CommentRow): Dto<typeof commentResultSchema> {
  return { id: row.id, version: row.version };
}

type AuditDto = NonNullable<Dto<typeof historySchema>["entries"][number]["oldValues"]>;

type AuditValue = AuditValues[string];
type AuditValueDto = AuditDto[string];

function isList(value: AuditValue): value is ReadonlyArray<string> {
  return Array.isArray(value);
}

function copyValue(value: AuditValue): AuditValueDto {
  if (value === null || typeof value !== "object") {
    return value;
  }
  return isList(value) ? [...value] : { ...value };
}

/** Veränderbare Kopie für die Antwort; Listen aus dem Audit-Log sind schreibgeschützt typisiert. */
function auditCopy(values: AuditValues | null): AuditDto | null {
  if (values === null) {
    return null;
  }
  const copy: AuditDto = {};
  for (const [key, value] of Object.entries(values)) {
    copy[key] = copyValue(value);
  }
  return copy;
}

function toHistory(history: History): Dto<typeof historySchema> {
  return {
    entries: history.entries.map((entry) => ({
      id: entry.id,
      at: entry.at.toISOString(),
      entity: entry.entity,
      entityId: entry.entityId,
      operation: entry.operation,
      actorName: entry.actorName,
      oldValues: auditCopy(entry.oldValues),
      newValues: auditCopy(entry.newValues),
    })),
    truncated: history.truncated,
  };
}

/** Dateiname ohne Zeichen, die Betriebssysteme nicht mögen. */
function fileNameOf(name: string): string {
  return `${name.replaceAll(/[^\p{L}\p{N} ._-]/gu, "").trim() || "Revision"}.csv`;
}

const optionalUuid = new ParseUUIDPipe({ optional: true });
const optionalNumber = new ParseIntPipe({ optional: true });
const optionalFlag = new ParseBoolPipe({ optional: true });

const PAGE_LIMIT = 200;
function PageParameters() {
  return applyDecorators(
    ApiQuery({ name: "offset", required: false, schema: { type: "integer", minimum: 0 } }),
    ApiQuery({
      name: "limit",
      required: false,
      schema: { type: "integer", minimum: 1, maximum: PAGE_LIMIT },
    }),
  );
}
function pageBounds(offset = 0, limit = PAGE_LIMIT) {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > PAGE_LIMIT
  ) {
    throw apiError(400, "VALIDATION", "Start ab 0 und Seitengrösse von 1 bis 200 angeben.");
  }
  return { offset, limit };
}

function deviationRow(entry: Dto<typeof reviewStateSchema>["deviations"][number]) {
  return {
    objectId: entry.objectId,
    objectVersion: entry.objectVersion,
    objectName: entry.objectName,
    fieldDevice: entry.fieldDevice,
    field: entry.field,
    display: entry.display,
    confirmed: entry.confirmed,
  };
}

/** Ältere Revisionen haben keine Grösse pro Objekt: als leer ausgeben. */
function snapshotObject(object: SnapshotObject): SnapshotObject & { readonly size: string | null } {
  return { ...object, size: object.size ?? null };
}

@ApiTags("Prüfen und Freigeben")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class ReviewController {
  constructor(private readonly reviews: ReviewService) {}

  /** Stand der Prüfung: Aktionen, Befunde, Abweichungen, Revisionen (FA-701 bis FA-703, PR-18). */
  @Get("controllers/:id/review")
  @ApiQuery({
    name: "summary",
    required: false,
    type: Boolean,
    description: "Bei true nur die Anzahlen der Objektabweichungen liefern.",
  })
  @ZodResponse(200, reviewStateSchema)
  async state(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("summary", optionalFlag) summary: boolean | undefined,
  ): Promise<Dto<typeof reviewStateSchema>> {
    const state = unwrap(await this.reviews.state(context, id));
    return {
      controller: state.controller,
      actions: [...state.actions],
      findings: [...state.findings],
      deviationCounts: {
        total: state.deviations.length,
        open: state.deviations.filter((entry) => !entry.confirmed).length,
      },
      deviations: summary ? [] : state.deviations.map(deviationRow),
      canConfirm: state.canConfirm,
      canComment: state.canComment,
      canReadHistory: state.canReadHistory,
      revisions: state.revisions.map(toRevision),
      openComments: state.openComments,
      projectTemplates: state.projectTemplates.map(toTemplate),
      canConfirmTemplates: state.canConfirmTemplates,
    };
  }

  /** Statusübergang (FA-701, FA-702); Freigabe und Abnahme halten eine Revision fest (FA-703). */
  @Post("controllers/:id/actions")
  @HttpCode(200)
  @ZodResponse(200, actionResultSchema)
  async act(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: actionBody }) body: ActionBody,
  ): Promise<Dto<typeof actionResultSchema>> {
    const result = unwrap(
      await this.reviews.act(
        context,
        id,
        body.action,
        body.version,
        body.revisionName,
        body.acceptanceToken,
      ),
    );
    return {
      status: result.status,
      version: result.version,
      revision: result.revision === undefined ? null : toRevision(result.revision),
    };
  }

  /** Objektabweichungen einer SPS seitenweise lesen (PR-18, NFA-102). */
  @Get("controllers/:id/deviations")
  @PageParameters()
  @ApiQuery({ name: "onlyOpen", type: Boolean, required: false })
  @ZodResponse(200, deviationPageSchema)
  async deviations(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("offset", optionalNumber) offset: number | undefined,
    @Query("limit", optionalNumber) limit: number | undefined,
    @Query("onlyOpen", optionalFlag) onlyOpen: boolean | undefined,
  ): Promise<Dto<typeof deviationPageSchema>> {
    const entries = unwrap(
      await this.reviews.deviationPage(context, id, {
        ...pageBounds(offset, limit),
        onlyOpen: onlyOpen ?? false,
      }),
    );
    return {
      counts: entries.counts,
      rows: entries.rows.map(deviationRow),
    };
  }

  /** Abweichungen bestätigen (PR-18). */
  @Post("controllers/:id/deviation-confirmations")
  @HttpCode(200)
  @ZodResponse(200, confirmResultSchema)
  async confirm(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: confirmBody }) body: ConfirmBody,
  ): Promise<Dto<typeof confirmResultSchema>> {
    return { confirmed: unwrap(await this.reviews.confirm(context, id, body.items)) };
  }

  @Get("controllers/:id/revisions")
  @ZodResponse(200, revisionListSchema)
  async revisions(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof revisionListSchema>> {
    return unwrap(await this.reviews.revisions(context, id)).map(toRevision);
  }

  /** Vergleich mit einer anderen Revision oder ohne `to` mit dem aktuellen Stand (FA-703). */
  @Get("revisions/:id/compare")
  @ApiQuery({ name: "to", required: false })
  @PageParameters()
  @ZodResponse(200, comparisonSchema)
  async compare(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("to", optionalUuid) to: string | undefined,
    @Query("offset", optionalNumber) offset: number | undefined,
    @Query("limit", optionalNumber) limit: number | undefined,
  ): Promise<Dto<typeof comparisonSchema>> {
    // Ohne Seitenauswahl bleibt der bisherige vollständige Vergleich verfügbar.
    const page =
      offset === undefined && limit === undefined ? undefined : pageBounds(offset, limit);
    const result = unwrap(await this.reviews.compare(context, id, to));
    const totals = {
      added: result.added.length,
      removed: result.removed.length,
      changed: result.changed.length,
    };
    function segment<T>(items: ReadonlyArray<T>, preceding = 0) {
      if (!page) {
        return items;
      }
      const start = page.offset - preceding;
      return items.slice(Math.max(0, start), Math.max(0, start + page.limit));
    }
    return {
      from: { id: result.from.id, name: result.from.name },
      to:
        result.to === undefined
          ? { id: null, name: "Aktueller Stand" }
          : { id: result.to.id, name: result.to.name },
      totals,
      added: segment(result.added).map(snapshotObject),
      removed: segment(result.removed, totals.added).map(snapshotObject),
      changed: segment(result.changed, totals.added + totals.removed).map((entry) => ({
        before: snapshotObject(entry.before),
        after: snapshotObject(entry.after),
        changes: [...entry.changes],
      })),
    };
  }

  /** CSV einer Revision (Pflichtenheft 6.5). */
  @Get("revisions/:id/export.csv")
  @ZodResponse(200, csvExportSchema)
  async exportCsv(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof csvExportSchema>> {
    const result = unwrap(await this.reviews.exportCsv(context, id));
    return { fileName: fileNameOf(result.name), content: result.csv };
  }

  @Get("controllers/:id/history")
  @ZodResponse(200, historySchema)
  async controllerHistory(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof historySchema>> {
    return this.history(context, { kind: "controller", id });
  }

  @Get("field-devices/:id/history")
  @ZodResponse(200, historySchema)
  async deviceHistory(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof historySchema>> {
    return this.history(context, { kind: "field-device", id });
  }

  /** Vollständige Historie eines Objekts (FA-704). */
  @Get("bacnet-objects/:id/history")
  @ZodResponse(200, historySchema)
  async objectHistory(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof historySchema>> {
    return this.history(context, { kind: "object", id });
  }

  private async history(
    context: TenantContext,
    target: HistoryTarget,
  ): Promise<Dto<typeof historySchema>> {
    return toHistory(unwrap(await this.reviews.history(context, target)));
  }

  @Get("controllers/:id/comments")
  @ZodResponse(200, commentListSchema)
  async comments(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof commentListSchema>> {
    return unwrap(await this.reviews.comments(context, id)).map(toComment);
  }

  /** Kommentar an Controller, Feldgerät oder Objekt (FA-705). */
  @Post("controllers/:id/comments")
  @ZodResponse(201, commentResultSchema)
  async addComment(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: commentBody }) body: CommentBody,
  ): Promise<Dto<typeof commentResultSchema>> {
    return toCommentResult(
      unwrap(
        await this.reviews.addComment(context, id, {
          fieldDeviceId: body.fieldDeviceId,
          bacnetObjectId: body.bacnetObjectId,
          text: body.text,
        }),
      ),
    );
  }

  @Patch("comments/:id")
  @ZodResponse(200, commentResultSchema)
  async setCommentStatus(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: commentStatusBody }) body: CommentStatusBody,
  ): Promise<Dto<typeof commentResultSchema>> {
    return toCommentResult(
      unwrap(await this.reviews.setCommentStatus(context, id, body.status, body.version)),
    );
  }
}
