import { templateObjectsMessage } from "@infralink/domain";
import type { CatalogCombination, CatalogContent } from "@infralink/domain";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  MaxFileSizeValidator,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { B4RequestRow, DeviceUse } from "./catalog-usage.repository.ts";
import type { CatalogVersionRow, TemplateRow } from "./catalog.repository.ts";
import { toCatalogTemplate } from "./catalog.repository.ts";
import {
  b4RequestSchema,
  bindCatalogBody,
  catalogContentSchema,
  catalogImportReportSchema,
  catalogVersionSchema,
  combinationStatusBody,
  createB4RequestBody,
  createDraftBody,
  decideB4RequestBody,
  outdatedDeviceSchema,
  publishBody,
  replacementSchema,
  saveTemplateBody,
  templateSchema,
} from "./catalog.schemas.ts";
import type {
  BindCatalogBody,
  CombinationStatusBody,
  CreateB4RequestBody,
  CreateDraftBody,
  DecideB4RequestBody,
  PublishBody,
  SaveTemplateBody,
} from "./catalog.schemas.ts";
import { CatalogService } from "./catalog.service.ts";
import type { CatalogError, CatalogImportReport, OutdatedDevice } from "./catalog.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;
type UploadedWorkbook = { readonly buffer: Buffer };

const MAX_UPLOAD = 20 * 1024 * 1024;
const PATTERN = /^[A-Za-z0-9]{3}[A-Za-z0-9]{3}(NN|\d{2})$/;

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: CatalogError): never {
  switch (error.code) {
    case "OBJECTS":
      throw apiError(400, "OBJECTS", templateObjectsMessage(error.error));
    case "FORBIDDEN":
      throw apiError(
        403,
        "FORBIDDEN",
        "Kataloge pflegt und veröffentlicht nur der Bauherr/MTE (FA-403).",
      );
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "VERSION_CONFLICT":
      throw apiError(409, "VERSION_CONFLICT", "Der Datensatz wurde inzwischen geändert.");
    case "DUPLICATE":
      throw apiError(409, "DUPLICATE", "Diesen Eintrag gibt es bereits.");
    case "INVALID_REFERENCE":
      throw apiError(
        409,
        "INVALID_REFERENCE",
        "Die Katalogversion wird noch verwendet und lässt sich nicht löschen.",
      );
    case "CHECK_FAILED":
      throw apiError(
        422,
        "VALIDATION",
        error.constraint === "catalog_version_published"
          ? "Projekte binden sich nur an veröffentlichte Katalogversionen."
          : "Ein Wert liegt ausserhalb des erlaubten Bereichs.",
      );
    case "PUBLISHED":
      throw apiError(
        409,
        "PUBLISHED",
        "Veröffentlichte Katalogversionen sind unveränderlich (FA-403).",
      );
    case "NO_CATALOG":
      throw apiError(404, "NO_CATALOG", "Es ist noch keine Katalogversion veröffentlicht.");
    case "NOT_A_WORKBOOK":
      throw apiError(
        422,
        "NOT_A_WORKBOOK",
        "Die Datei ist keine lesbare Excel-Datei (.xlsx oder .xlsm).",
      );
    case "SHEET_MISSING":
      throw apiError(422, "SHEET_MISSING", `Das Blatt «${error.sheet}» fehlt in der Datei.`);
    case "SHEET_LAYOUT":
      throw apiError(
        422,
        "SHEET_LAYOUT",
        `Das Blatt «${error.sheet}» hat einen unbekannten Aufbau: erwartet ${error.expected}.`,
      );
    case "PR-06":
      throw apiError(
        422,
        "PR-06",
        "Für Räume und Zonen ein Kürzel von R01 bis R99 oder Z01 bis Z99 angeben.",
      );
    case "NO_PLANT_RANGE":
      throw apiError(
        422,
        "NO_PLANT_RANGE",
        `Anlage ${error.plantCode} liegt in keinem Anlageart-Bereich des Katalogs.`,
      );
    case "COMBINATION_EXISTS":
      throw apiError(
        409,
        "COMBINATION_EXISTS",
        "Diese Kombination ist für die Anlage bereits zulässig.",
      );
    case "DECIDED":
      throw apiError(409, "DECIDED", "Über diesen Antrag ist bereits entschieden.");
    case "BASE_OUTDATED":
      throw apiError(
        409,
        "BASE_OUTDATED",
        `Der Entwurf beruht auf Version ${error.baseNumber ?? "–"}, inzwischen ist Version ${error.latestNumber} veröffentlicht. Bitte einen neuen Entwurf anlegen und die Änderungen dort übernehmen.`,
      );
    case "REQUEST_EXISTS":
      throw apiError(409, "REQUEST_EXISTS", "Für diese Kombination ist bereits ein Antrag offen.");
    default:
      return error satisfies never;
  }
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: CatalogError },
): T {
  return result.ok ? result.value : httpError(result.error);
}

function toVersion(row: CatalogVersionRow): Dto<typeof catalogVersionSchema> {
  return {
    id: row.id,
    number: row.number,
    label: row.label,
    status: row.status,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    version: row.version,
  };
}

function toContent(
  version: CatalogVersionRow,
  content: CatalogContent,
): Dto<typeof catalogContentSchema> {
  return catalogContentSchema.parse({
    ...content,
    version: toVersion(version),
    combinations: content.combinations.map((entry) => ({
      from: entry.plantCodeRange.from,
      to: entry.plantCodeRange.to,
      systemPart: entry.systemPart,
      apparatus: entry.apparatus,
      status: entry.status,
      origin: entry.origin,
    })),
  });
}

function deviceName(row: DeviceUse): string {
  const position = String(row.position).padStart(2, "0");
  return `${String(row.groupNumber).padStart(3, "0")} ${row.plantCode} · ${row.controllerLetter}AA · ${row.systemPart}${row.apparatus}${position}`;
}

function toChanges(
  changes: OutdatedDevice["changes"],
): Dto<typeof outdatedDeviceSchema>["changes"] {
  return changes.map((change) => ({
    kind: change.kind,
    address: change.address,
    fields:
      change.kind === "changed"
        ? [...change.fields, ...(change.hwPointsChanged ? ["hwPoints"] : [])]
        : [],
  }));
}

function toUse(row: DeviceUse): Omit<Dto<typeof replacementSchema>, "reason"> {
  return {
    fieldDeviceId: row.fieldDeviceId,
    controllerId: row.controllerId,
    cabinetId: row.cabinetId,
    deviceName: deviceName(row),
    templatePattern: row.templatePattern,
    templateVersion: row.templateVersion,
  };
}

function toRequest(row: B4RequestRow): Dto<typeof b4RequestSchema> {
  return b4RequestSchema.parse({
    ...row,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

function combination(entry: CombinationStatusBody): CatalogCombination {
  return {
    plantCodeRange: { from: entry.from, to: entry.to },
    systemPart: entry.systemPart,
    apparatus: entry.apparatus,
  };
}

function flat(entry: CatalogCombination) {
  return {
    from: entry.plantCodeRange.from,
    to: entry.plantCodeRange.to,
    systemPart: entry.systemPart,
    apparatus: entry.apparatus,
  };
}

function toReport(report: CatalogImportReport): Dto<typeof catalogImportReportSchema> {
  return {
    counts: report.counts,
    templates: {
      added: [...report.diff.templates.added],
      changed: report.diff.templates.changed.map((entry) => ({
        pattern: entry.pattern,
        title: entry.title,
        titleChanged: entry.titleChanged,
        changes: toChanges(entry.changes),
      })),
      removed: [...report.diff.templates.removed],
      unchanged: report.diff.templates.unchanged,
    },
    combinations: {
      added: report.diff.combinations.added.map(flat),
      retiring: report.diff.combinations.retiring.map(flat),
      reactivated: report.diff.combinations.reactivated.map(flat),
      keptFromRequests: report.diff.combinations.keptFromRequests.map(flat),
    },
    stateTexts: report.diff.stateTexts,
    notificationClasses: report.diff.notificationClasses,
    plantCodeRanges: report.diff.plantCodeRanges,
    issues: [...report.issues],
    version: report.version === undefined ? null : toVersion(report.version),
  };
}

function toTemplate(row: TemplateRow): Dto<typeof templateSchema> {
  return templateSchema.parse(toCatalogTemplate(row));
}

const upload = new ParseFilePipe({
  validators: [new MaxFileSizeValidator({ maxSize: MAX_UPLOAD })],
  exceptionFactory: () =>
    apiError(
      422,
      "FILE_REQUIRED",
      "Bitte die B5-Mastervorlage (.xlsx oder .xlsm) bis 20 MB wählen.",
    ),
});

const fileBody = {
  schema: {
    type: "object" as const,
    required: ["file"],
    properties: {
      file: { type: "string" as const, format: "binary" },
      label: { type: "string" as const },
    },
  },
};

const projectQuery = new ParseUUIDPipe({ optional: true });

@ApiTags("Kataloge")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("catalog-versions")
  @ZodResponse(200, z.array(catalogVersionSchema))
  async versions(
    @CurrentTenant() context: TenantContext,
  ): Promise<ReadonlyArray<Dto<typeof catalogVersionSchema>>> {
    return (await this.catalog.listVersions(context)).map(toVersion);
  }

  /** Neuer Entwurf als Kopie der neuesten veröffentlichten Version (FA-402). */
  @Post("catalog-versions")
  @ZodResponse(201, catalogVersionSchema)
  async createDraft(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: createDraftBody }) body: CreateDraftBody,
  ): Promise<Dto<typeof catalogVersionSchema>> {
    return toVersion(unwrap(await this.catalog.createDraft(context, body.label)));
  }

  /** Neueste veröffentlichte Version mit Inhalt: Vorlagen-Bibliothek (FA-555). */
  @Get("catalog")
  @ZodResponse(200, catalogContentSchema)
  async current(
    @CurrentTenant() context: TenantContext,
  ): Promise<Dto<typeof catalogContentSchema>> {
    const { version, content } = unwrap(await this.catalog.version(context, undefined));
    return toContent(version, content);
  }

  @Get("catalog-versions/:id")
  @ZodResponse(200, catalogContentSchema)
  async version(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof catalogContentSchema>> {
    const { version, content } = unwrap(await this.catalog.version(context, id));
    return toContent(version, content);
  }

  @Delete("catalog-versions/:id")
  @HttpCode(204)
  async deleteDraft(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    unwrap(await this.catalog.deleteDraft(context, id));
  }

  /** Veröffentlichen, nur Bauherr/MTE (FA-403). */
  @Post("catalog-versions/:id/publish")
  @HttpCode(200)
  @ZodResponse(200, catalogVersionSchema)
  async publish(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: publishBody }) body: PublishBody,
  ): Promise<Dto<typeof catalogVersionSchema>> {
    return toVersion(unwrap(await this.catalog.publish(context, id, body.version)));
  }

  /** Vorlage im Entwurf anlegen oder ändern (FA-401, FA-408). */
  @Put("catalog-versions/:id/templates/:pattern")
  @ZodResponse(200, templateSchema)
  async saveTemplate(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("pattern") pattern: string,
    @Body({ schema: saveTemplateBody }) body: SaveTemplateBody,
  ): Promise<Dto<typeof templateSchema>> {
    if (!PATTERN.test(pattern)) {
      throw apiError(
        422,
        "VALIDATION",
        "Das Muster hat die Form Anlageteil + Apparat + NN, z. B. AaaPueNN.",
      );
    }
    const { version, ...values } = body;
    return toTemplate(
      unwrap(await this.catalog.saveTemplate(context, id, version, { pattern, ...values })),
    );
  }

  /** B4-Eintrag im Entwurf auslaufend setzen oder wieder aktivieren (FA-404). */
  @Put("catalog-versions/:id/combinations/status")
  @HttpCode(204)
  async combinationStatus(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: combinationStatusBody }) body: CombinationStatusBody,
  ): Promise<void> {
    unwrap(
      await this.catalog.setCombinationStatus(
        context,
        id,
        body.version,
        combination(body),
        body.status,
      ),
    );
  }

  /** Prüfbericht zur Mastervorlage, ohne zu speichern (Pflichtenheft 6.3). */
  @Post("catalog-imports/preview")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(fileBody)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, catalogImportReportSchema)
  async previewImport(
    @CurrentTenant() context: TenantContext,
    @UploadedFile(upload) file: UploadedWorkbook,
  ): Promise<Dto<typeof catalogImportReportSchema>> {
    return toReport(unwrap(await this.catalog.importMaster(context, file.buffer, undefined)));
  }

  /** Mastervorlage als neuen Entwurf übernehmen; veröffentlicht wird danach bewusst (FA-403). */
  @Post("catalog-imports")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(fileBody)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, catalogImportReportSchema)
  async applyImport(
    @CurrentTenant() context: TenantContext,
    @UploadedFile(upload) file: UploadedWorkbook,
    @Body() body: unknown,
  ): Promise<Dto<typeof catalogImportReportSchema>> {
    const parsed = z.object({ label: z.string().trim().min(1).max(120) }).safeParse(body);
    if (!parsed.success) {
      throw apiError(
        422,
        "VALIDATION",
        "Bitte eine Bezeichnung für die neue Version angeben, z. B. «Master V2.2.3».",
      );
    }
    return toReport(
      unwrap(await this.catalog.importMaster(context, file.buffer, parsed.data.label)),
    );
  }

  /** Feldgeräte mit veralteter Vorlagenversion und ihre Unterschiede (FA-405, PR-19). */
  @Get("catalog/outdated")
  @ApiQuery({ name: "projectId", required: false, schema: { type: "string", format: "uuid" } })
  @ZodResponse(200, z.array(outdatedDeviceSchema))
  async outdated(
    @CurrentTenant() context: TenantContext,
    @Query("projectId", projectQuery) projectId: string | undefined,
  ): Promise<ReadonlyArray<Dto<typeof outdatedDeviceSchema>>> {
    return unwrap(await this.catalog.outdated(context, projectId)).map((row) => ({
      ...toUse(row),
      latestVersion: row.latestVersion,
      changes: toChanges(row.changes),
    }));
  }

  /** Liste «Ersatz nötig»: Feldgeräte mit auslaufender B4-Kombination (FA-404, PR-07). */
  @Get("catalog/replacements")
  @ApiQuery({ name: "projectId", required: false, schema: { type: "string", format: "uuid" } })
  @ZodResponse(200, z.array(replacementSchema))
  async replacements(
    @CurrentTenant() context: TenantContext,
    @Query("projectId", projectQuery) projectId: string | undefined,
  ): Promise<ReadonlyArray<Dto<typeof replacementSchema>>> {
    return unwrap(await this.catalog.needingReplacement(context, projectId)).map((row) => ({
      ...toUse(row),
      reason: row.reason,
    }));
  }

  @Get("b4-requests")
  @ZodResponse(200, z.array(b4RequestSchema))
  async requests(
    @CurrentTenant() context: TenantContext,
  ): Promise<ReadonlyArray<Dto<typeof b4RequestSchema>>> {
    return (await this.catalog.listRequests(context)).map(toRequest);
  }

  /** B4-Antrag für eine fehlende Kombination (FA-406). */
  @Post("b4-requests")
  @ZodResponse(201, b4RequestSchema)
  async createRequest(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: createB4RequestBody }) body: CreateB4RequestBody,
  ): Promise<Dto<typeof b4RequestSchema>> {
    return toRequest(unwrap(await this.catalog.createRequest(context, body)));
  }

  /** Entscheid: Freigabe erzeugt eine neue B4-Version (FA-407). */
  @Post("b4-requests/:id/decision")
  @HttpCode(200)
  @ZodResponse(200, b4RequestSchema)
  async decide(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: decideB4RequestBody }) body: DecideB4RequestBody,
  ): Promise<Dto<typeof b4RequestSchema>> {
    return toRequest(unwrap(await this.catalog.decideRequest(context, id, body.version, body)));
  }

  /** Projekt an eine veröffentlichte Katalogversion binden (Issue #48). */
  @Put("projects/:id/catalog-version")
  @HttpCode(204)
  async bind(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: bindCatalogBody }) body: BindCatalogBody,
  ): Promise<void> {
    unwrap(await this.catalog.bindProject(context, id, body.version, body.catalogVersionId));
  }
}
