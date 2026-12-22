import type { ImportPlan } from "@infralink/domain";
import { cabinetLabel, isPlantDatabaseChange } from "@infralink/domain";
import {
  Controller,
  HttpCode,
  MaxFileSizeValidator,
  ParseFilePipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiQuery, ApiConsumes, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import { importReportSchema } from "./imports.schemas.ts";
import type { ImportReportDto } from "./imports.schemas.ts";
import { PlantDatabaseService } from "./plant-database.service.ts";
import type { ImportFailure, ImportReport } from "./plant-database.service.ts";

/** Hochgeladene Datei, wie Multer sie liefert (nur die genutzten Felder). */
type UploadedWorkbook = {
  readonly buffer: Buffer;
  readonly originalname: string;
  readonly size: number;
};

/** Die Anlagedatenbank hat rund 450 KB; 20 MB lassen viel Reserve. */
const MAX_UPLOAD = 20 * 1024 * 1024;

const fileBody = {
  schema: {
    type: "object" as const,
    required: ["file"],
    properties: { file: { type: "string" as const, format: "binary" } },
  },
};

function httpError(error: ImportFailure): never {
  switch (error.code) {
    case "FORBIDDEN":
      throw apiError(403, "FORBIDDEN", "Den Import führt nur der Bauherr aus.");
    case "NOT_A_WORKBOOK":
      throw apiError(
        422,
        "NOT_A_WORKBOOK",
        "Die Datei ist keine lesbare Excel-Datei (.xlsx oder .xlsm).",
      );
    case "SHEET_MISSING":
      throw apiError(422, "SHEET_MISSING", `Das Blatt «${error.sheet}» fehlt in der Datei.`);
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        "VERSION_CONFLICT",
        "Die Datei oder der geprüfte Stand hat sich geändert. Bitte die Datei erneut prüfen. Es wurde nichts übernommen.",
      );
    case "IMPORT_CONFLICT":
      if (
        error.constraint === "sps_controller_device_name_uq" ||
        error.constraint === "bacnet_object_name_uq"
      ) {
        throw apiError(
          409,
          "PR-01",
          "Ein BACnet-Name ist im Mandanten schon vergeben. Die Datei wurde nicht übernommen (PR-01).",
        );
      }
      throw apiError(
        409,
        "IMPORT_CONFLICT",
        `Die Daten verletzen eine Regel der Datenbank (${error.constraint}); es wurde nichts übernommen.`,
      );
    case "COLUMNS_MISSING":
      throw apiError(422, "COLUMNS_MISSING", `Es fehlen Spalten: ${error.missing.join(", ")}.`);
    default:
      return error satisfies never;
  }
}

type Planned = { readonly action: string };

function count(entries: ReadonlyArray<Planned>, action: string): number {
  return entries.filter((entry) => entry.action === action).length;
}

function changed<T extends Planned>(entries: ReadonlyArray<T>): ReadonlyArray<T> {
  return entries.filter((entry) => entry.action !== "unchanged");
}

function toReport(report: ImportReport): ImportReportDto {
  const { plan } = report;
  return {
    checksum: report.checksum,
    applied: report.applied !== undefined,
    summary: {
      buildingGroups: plan.newGroups.length,
      iwsCodes: plan.newIwsCodes.length,
      cabinets: {
        create: count(plan.cabinets, "create"),
        update: count(plan.cabinets, "update"),
        unchanged: count(plan.cabinets, "unchanged"),
      },
      plants: {
        create: count(plan.plants, "create"),
        update: count(plan.plants, "update"),
        unchanged: count(plan.plants, "unchanged"),
        conflict: count(plan.plants, "conflict"),
      },
      marked: markedCount(plan),
      missing: plan.missing.length,
      errors: report.errors.length,
    },
    newBuildingGroups: [...plan.newGroups],
    newIwsCodes: plan.newIwsCodes.map((iws) => `${iws.letter}${iws.number}`),
    cabinets: changed(plan.cabinets).map((entry) => ({
      action: entry.action,
      number: cabinetLabel(entry.cabinet),
      name: entry.cabinet.name,
      changes: entry.action === "update" ? [...entry.changes] : [],
      issue: entry.cabinet.issue ?? null,
      row: entry.cabinet.row,
    })),
    plants: changed(plan.plants).map((entry) => ({
      action: entry.action,
      number: `${String(entry.buildingGroup).padStart(3, "0")} ${entry.code}`,
      name: entry.plant.name,
      changes: [...entry.changes],
      issue: entry.plant.issue ?? null,
      row: entry.plant.row,
    })),
    missing: plan.missing.map(({ kind, label }) => ({ kind, label })),
    errors: [...report.errors],
  };
}

function markedCount(plan: ImportPlan): number {
  return (
    plan.cabinets.filter(
      (entry) => isPlantDatabaseChange(entry.action) && entry.cabinet.issue !== undefined,
    ).length +
    plan.plants.filter(
      (entry) => isPlantDatabaseChange(entry.action) && entry.plant.issue !== undefined,
    ).length
  );
}

const upload = new ParseFilePipe({
  validators: [new MaxFileSizeValidator({ maxSize: MAX_UPLOAD })],
  exceptionFactory: () =>
    apiError(422, "FILE_REQUIRED", "Bitte eine Excel-Datei (.xlsx oder .xlsm) bis 20 MB wählen."),
});

@ApiTags("Import")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("imports/plant-database")
export class ImportsController {
  constructor(private readonly plantDatabase: PlantDatabaseService) {}

  /** Prüfbericht ohne Übernahme (Pflichtenheft 6: Vorschau vor dem Import). */
  @Post("preview")
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(fileBody)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, importReportSchema)
  async preview(
    @CurrentTenant() context: TenantContext,
    @UploadedFile(upload) file: UploadedWorkbook,
  ): Promise<ImportReportDto> {
    const result = await this.plantDatabase.run(context, file.buffer, undefined);
    return result.ok ? toReport(result.value) : httpError(result.error);
  }

  /** Übernahme: Neues ergänzen, Bezeichnungen übernehmen, provisorische Nummern bestätigen (FA-202). */
  @Post()
  @ApiQuery({ name: "checksum", required: true })
  @HttpCode(200)
  @ApiConsumes("multipart/form-data")
  @ApiBody(fileBody)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD } }))
  @ZodResponse(200, importReportSchema)
  async apply(
    @CurrentTenant() context: TenantContext,
    @Query("checksum") checksum: string,
    @UploadedFile(upload) file: UploadedWorkbook,
  ): Promise<ImportReportDto> {
    if (typeof checksum !== "string" || !/^[0-9a-f]{64}$/.test(checksum)) {
      throw apiError(400, "CHECKSUM", "Die Prüfsumme aus der Vorschau fehlt.");
    }
    const result = await this.plantDatabase.run(context, file.buffer, checksum);
    return result.ok ? toReport(result.value) : httpError(result.error);
  }
}
