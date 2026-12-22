import type { BacnetObjectType, Responsibility } from "@infralink/domain";
import { BACNET_OBJECT_TYPES, isOneOf, RESPONSIBILITIES } from "@infralink/domain";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import type { BacnetObjectRow, FieldDeviceRow } from "./field-device.repository.ts";
import { hwPointsOf } from "./field-device.repository.ts";
import {
  bulkBody,
  bulkResultSchema,
  createDeviceBody,
  createdDeviceSchema,
  deviceDetailSchema,
  deviceListSchema,
  deviceOptionsSchema,
  objectPageSchema,
  previewSchema,
  saveDeviceBody,
  versionBody,
} from "./field-device.schemas.ts";
import type {
  BulkBody,
  CreateDeviceBody,
  SaveDeviceBody,
  VersionBody,
} from "./field-device.schemas.ts";
import { FieldDeviceService } from "./field-device.service.ts";
import type { DeviceDetail, FieldDeviceError } from "./field-device.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;

const PAGE_LIMIT = 500;

function scopeLabel(scope: string | undefined): string {
  switch (scope) {
    case "structure":
      return "Feldgeräte anlegen und ändern";
    case "p-object":
      return "P-Objekte bearbeiten";
    case "u-object":
      return "U-Objekte bearbeiten";
    case "execution-data":
      return "Ausführungsdaten bearbeiten";
    default:
      return "diese Änderung";
  }
}

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: FieldDeviceError): never {
  switch (error.code) {
    case "FORBIDDEN":
      throw apiError(
        403,
        "FORBIDDEN",
        `Im aktuellen Status des Controllers fehlt Ihnen das Recht für ${scopeLabel(error.scope)} (Pflichtenheft 2.3).`,
      );
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        "VERSION_CONFLICT",
        "Das Feldgerät wurde inzwischen geändert. Bitte neu laden.",
      );
    case "DUPLICATE":
      if (error.existingDeviceName) {
        const message = `Das Feldgerät «${error.existingDeviceName}» ist in diesem Controller bereits vorhanden.`;
        const hint = "Eine andere Position wählen.";
        throw apiError(409, "DUPLICATE", `${message} (PR-01) ${hint}`, [
          {
            rule: "PR-01",
            severity: "blocks-save",
            target: { fieldDevice: error.existingDeviceName, field: "position" },
            message,
            hint,
          },
        ]);
      }
      throw apiError(
        409,
        "DUPLICATE",
        error.constraint === "bacnet_object_name_uq"
          ? "Dieser Object Name ist im Mandanten schon vergeben (PR-01). Zuordnung und Position prüfen."
          : error.constraint === "field_device_name_uq"
            ? "Diesen Namen gibt es im Controller schon (PR-01). Eine andere Position wählen."
            : "Diesen Eintrag gibt es bereits.",
      );
    case "INVALID_REFERENCE":
      throw apiError(
        409,
        "INVALID_REFERENCE",
        "Ein Bezug ist ungültig, z. B. eine Anlage, die der Controller nicht steuert.",
      );
    case "CHECK_FAILED":
      if (error.constraint === "object_bmk_requires_hw") {
        throw apiError(
          422,
          "VALIDATION",
          "Ein Objekt-BMK ist nur bei HW-Punkten möglich. Das BMK des Feldgeräts verwenden.",
        );
      }
      throw apiError(422, "VALIDATION", "Ein Wert liegt ausserhalb des erlaubten Bereichs.");
    case "NO_CATALOG":
      throw apiError(409, "NO_CATALOG", "Es ist noch keine Katalogversion veröffentlicht.");
    case "PLANT_NOT_CONTROLLED":
      throw apiError(
        422,
        "PLANT_NOT_CONTROLLED",
        "Der Controller steuert diese Anlage nicht (FA-208).",
      );
    case "ROOM_MISSING":
      throw apiError(
        422,
        "ROOM_MISSING",
        `Raum/Zone ${error.room} gibt es in dieser Anlage noch nicht. Zuerst anlegen.`,
      );
    case "TEMPLATE_MISMATCH":
      throw apiError(
        422,
        "TEMPLATE_MISMATCH",
        `Vorlage ${error.pattern} passt nicht zu Anlageteil und Apparat.`,
      );
    case "PR-06":
      throw apiError(
        422,
        "PR-06",
        error.retiring
          ? "Diese Kombination ist in B4 auslaufend und für neue Feldgeräte nicht wählbar (FA-404)."
          : "Diese Kombination ist in B4 nicht definiert. Einen B4-Antrag stellen (FA-406).",
      );
    case "NO_FREE_POSITION":
      throw apiError(
        409,
        "NO_FREE_POSITION",
        "Für diesen Apparat ist keine Position 01–99 mehr frei.",
      );
    case "MATERIALIZE":
      if (error.error.code === "PR-03" && error.objectName) {
        const message = materializeMessage(error);
        throw apiError(422, "PR-03", message, [
          {
            rule: "PR-03",
            message,
            severity: "blocks-save",
            hint: "Text individuell oder Text fix kürzen.",
            target: { objectName: error.objectName, field: "description" },
          },
        ]);
      }
      throw apiError(422, error.error.code, materializeMessage(error));
    case "RULES":
      throw apiError(
        422,
        "RULES",
        error.findings[0]?.message ?? "Prüfregeln verletzt.",
        error.findings,
      );
    case "UP_TO_DATE":
      throw apiError(
        409,
        "UP_TO_DATE",
        "Das Feldgerät verwendet bereits die neueste Vorlagenversion.",
      );
    case "LOCKED":
      throw apiError(
        423,
        "LOCKED",
        `Das Feldgerät wird bearbeitet von ${error.holder.name === "" ? "einer anderen Person" : error.holder.name}.`,
      );
    default:
      return error satisfies never;
  }
}

function materializeMessage(error: Extract<FieldDeviceError, { code: "MATERIALIZE" }>): string {
  const detail = error.error;
  switch (detail.code) {
    case "PR-02":
      return `Der Name lässt sich nicht bilden: ${detail.segment} fehlt oder ist ungültig (PR-02).`;
    case "PR-03":
      return `Die Description von ${detail.address ?? "einem Objekt"} ist zu lang oder enthält einen Umbruch (PR-03).`;
    case "PR-12":
      return `Die Adresse ${detail.address} gibt es im Feldgerät schon (PR-12).`;
    case "ADDRESS":
      return `Die Adresse ${detail.address} ist ungültig: zweistellig, bei NC dreistellig.`;
    default:
      return detail satisfies never;
  }
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: FieldDeviceError },
): T {
  return result.ok ? result.value : httpError(result.error);
}

function toObject(row: BacnetObjectRow): Dto<typeof objectPageSchema>["rows"][number] {
  return {
    id: row.id,
    fieldDeviceId: row.fieldDeviceId,
    type: row.type,
    address: row.address,
    objectName: row.objectName,
    description: row.description,
    textFix: row.textFix,
    textIndividual: row.textIndividual,
    stateText: row.stateText,
    notificationClass: row.notificationClass,
    alarmDefinition: row.alarmDefinition,
    refObject: row.refObject,
    hwPoints: hwPointsOf(row),
    gmsVisible: row.gmsVisible,
    bmk: row.bmk,
    unit: row.unit,
    remark: row.remark,
    size: row.size,
    instanceNumber: row.instanceNumber,
    responsibility: row.responsibility,
    origin: row.origin,
    overrides: row.overrides,
    version: row.version,
  };
}

function specificationOf(row: FieldDeviceRow): Record<string, string> {
  return Object.fromEntries(
    Object.entries(row.specification).flatMap(([key, value]) =>
      typeof value === "string" ? [[key, value]] : [],
    ),
  );
}

type PlaceholderEntry = { alarmDefinition?: Array<string>; remark?: Array<string> };

/** Platzhalterwerte als veränderbare Kopie für die Antwort. */
function placeholdersOf(row: FieldDeviceRow): Map<string, PlaceholderEntry> {
  const result = new Map<string, PlaceholderEntry>();
  for (const [address, values] of Object.entries(row.placeholderValues)) {
    const entry: PlaceholderEntry = {};
    if (values.alarmDefinition !== undefined) {
      entry.alarmDefinition = [...values.alarmDefinition];
    }
    if (values.remark !== undefined) {
      entry.remark = [...values.remark];
    }
    result.set(address, entry);
  }
  return result;
}

/** Vorlagenwert für die Anzeige (FA-506); Objekte wie HW-Punkte werden nicht überschrieben. */
function primitive(value: unknown): string | number | boolean | null {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? value
    : null;
}

function toDetail(detail: DeviceDetail): Dto<typeof deviceDetailSchema> {
  const { device } = detail;
  return {
    device: {
      id: device.id,
      name: device.name,
      controllerId: device.controllerId,
      catalogVersionId: device.catalogVersionId,
      plantId: device.plantId,
      plantCode: device.plantCode,
      mstpDeviceId: device.mstpDeviceId,
      systemPart: device.systemPart,
      apparatus: device.apparatus,
      position: device.position,
      roomNumber: device.roomNumber,
      textIndividual: device.textIndividual,
      bmk: device.bmk,
      responsibility: device.responsibility,
      templatePattern: device.templatePattern,
      templateVersion: device.templateVersion,
      projectTemplateId: device.projectTemplateId,
      enabledOptionals: device.enabledOptionals,
      placeholderValues: Object.fromEntries(placeholdersOf(device)),
      specification: specificationOf(device),
      version: device.version,
    },
    objects: detail.objects.map(toObject),
    templateValues: Object.fromEntries(
      Object.entries(detail.templateValues).map(([address, values]) => [
        address,
        Object.fromEntries(
          Object.entries(values).map(([field, value]) => [field, primitive(value)]),
        ),
      ]),
    ),
    optionals: detail.optionals.map((entry) => ({ ...entry, group: entry.group ?? null })),
    openPlaceholders: [...detail.openPlaceholders],
    findings: [...detail.findings],
    update:
      detail.update === undefined
        ? null
        : {
            latestVersion: detail.update.latestVersion,
            changes: detail.update.changes.map((change) => ({
              kind: change.kind,
              address: change.address,
              fields:
                change.kind === "changed"
                  ? [...change.fields, ...(change.hwPointsChanged ? ["hwPoints"] : [])]
                  : [],
            })),
            conflicts: [...detail.update.conflicts],
          },
    canEdit: [...detail.canEdit],
  };
}

function createInput(body: CreateDeviceBody) {
  return { ...body, position: body.position };
}

function typeParam(value: string | undefined): BacnetObjectType | undefined {
  return value !== undefined && isOneOf(BACNET_OBJECT_TYPES, value) ? value : undefined;
}

function responsibilityParam(value: string | undefined): Responsibility | undefined {
  return value !== undefined && isOneOf(RESPONSIBILITIES, value) ? value : undefined;
}

/** FA-209: ohne Filter bleibt die Gesamtsicht für Prüfung und Export erhalten. */
function mstpParam(value: string | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "direct") {
    return null;
  }
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) {
    throw apiError(400, "INVALID_MSTP", "MS/TP-Gerät oder «direct» angeben.");
  }
  return parsed.data;
}

const optionalUuid = new ParseUUIDPipe({ optional: true });

@ApiTags("Feldgeräte")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class FieldDeviceController {
  constructor(private readonly devices: FieldDeviceService) {}

  /** Stufenweise Auswahl beim Anlegen (FA-501, FA-502). */
  @Get("controllers/:id/field-device-options")
  @ApiQuery({ name: "plantId", required: false })
  @ApiQuery({ name: "systemPart", required: false })
  @ApiQuery({ name: "apparatus", required: false })
  @ApiQuery({ name: "mstpDeviceId", type: String, required: false })
  @ZodResponse(200, deviceOptionsSchema)
  async options(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("plantId", optionalUuid) plantId: string | undefined,
    @Query("systemPart") systemPart: string | undefined,
    @Query("apparatus") apparatus: string | undefined,
    @Query("mstpDeviceId", optionalUuid) mstpDeviceId: string | undefined,
  ): Promise<Dto<typeof deviceOptionsSchema>> {
    const selection = {
      plantId,
      systemPart: systemPart === "" ? undefined : systemPart,
      apparatus: apparatus === "" ? undefined : apparatus,
      mstpDeviceId,
    };
    const options = unwrap(await this.devices.options(context, id, selection));
    return {
      catalogVersion: {
        id: options.catalogVersion.id,
        label: options.catalogVersion.label,
        number: options.catalogVersion.number,
      },
      plants: [...options.plants],
      systemParts: [...options.systemParts],
      rooms: [...options.rooms],
      apparatus: [...options.apparatus],
      templates: options.templates.map((template) => ({
        pattern: template.pattern,
        title: template.title,
        category: template.category,
        version: template.version,
        objectCount: template.objects.filter((object) => !object.optional).length,
        optionalCount: template.objects.filter((object) => object.optional).length,
      })),
      projectTemplates: options.projectTemplates.map((entry) => ({
        id: entry.id,
        label: entry.label,
        pattern: entry.template.pattern,
        title: entry.template.title,
        category: entry.template.category,
        version: entry.template.version,
        objectCount: entry.template.objects.filter((object) => !object.optional).length,
        optionalCount: entry.template.objects.filter((object) => object.optional).length,
      })),
      position: options.position ?? null,
      mstpDevices: [...options.mstpDevices],
    };
  }

  /** Live-Vorschau (FA-503). */
  @Post("controllers/:id/field-devices/preview")
  @HttpCode(200)
  @ZodResponse(200, previewSchema)
  async preview(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createDeviceBody }) body: CreateDeviceBody,
  ): Promise<Dto<typeof previewSchema>> {
    const preview = unwrap(await this.devices.preview(context, id, createInput(body)));
    return {
      fieldDeviceName: preview.fieldDeviceName,
      position: preview.position,
      objects: preview.objects.map((object) => ({
        type: object.type,
        address: object.address,
        objectName: object.objectName,
        description: object.description,
        notificationClass: object.notificationClass ?? null,
        hwPoints: {
          DO: object.hwPoints.DO ?? 0,
          AO: object.hwPoints.AO ?? 0,
          DI: object.hwPoints.DI ?? 0,
          AI: object.hwPoints.AI ?? 0,
        },
        origin: object.origin,
      })),
      openPlaceholders: [...preview.openPlaceholders],
      optionals: preview.optionals.map((entry) => ({ ...entry, group: entry.group ?? null })),
      b4: preview.b4,
    };
  }

  @Post("controllers/:id/field-devices")
  @ZodResponse(201, createdDeviceSchema)
  async create(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createDeviceBody }) body: CreateDeviceBody,
  ): Promise<Dto<typeof createdDeviceSchema>> {
    const device = unwrap(await this.devices.create(context, id, createInput(body)));
    return { id: device.id, version: device.version };
  }

  @Get("controllers/:id/field-devices")
  @ApiQuery({
    name: "mstpDeviceId",
    type: String,
    required: false,
    description: "MS/TP-ID oder direct für die SPS ohne Busgeräte, sonst alle",
  })
  @ZodResponse(200, deviceListSchema)
  async list(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("mstpDeviceId") mstpDeviceId: string | undefined,
  ): Promise<Dto<typeof deviceListSchema>> {
    const result = unwrap(await this.devices.list(context, id, mstpParam(mstpDeviceId)));
    return {
      devices: result.devices.map((device) => ({
        id: device.id,
        name: device.name,
        plantId: device.plantId,
        plantCode: device.plantCode,
        mstpDeviceId: device.mstpDeviceId,
        systemPart: device.systemPart,
        apparatus: device.apparatus,
        position: device.position,
        roomNumber: device.roomNumber,
        textIndividual: device.textIndividual,
        bmk: device.bmk,
        responsibility: device.responsibility,
        templatePattern: device.templatePattern,
        templateVersion: device.templateVersion,
        projectTemplateId: device.projectTemplateId,
        latestTemplateVersion: device.latestTemplateVersion ?? null,
        templateLabel: device.templateLabel,
        objectCount: device.objectCount,
        deviationCount: device.deviationCount,
        hwObjectCount: device.hwObjectCount,
        openPlaceholders: device.openPlaceholders,
        b4: device.b4,
        lockedBy: device.lockedBy ?? null,
        version: device.version,
      })),
      counters: result.counters,
      canEdit: [...result.canEdit],
    };
  }

  /** Objektliste mit Filtern, seitenweise (FA-552, NFA-102). */
  @Get("controllers/:id/objects")
  @ApiQuery({
    name: "mstpDeviceId",
    type: String,
    required: false,
    description: "MS/TP-ID oder direct für die SPS ohne Busgeräte, sonst alle",
  })
  @ApiQuery({ name: "type", required: false })
  @ApiQuery({ name: "plantId", required: false })
  @ApiQuery({ name: "responsibility", required: false })
  @ApiQuery({ name: "deviation", required: false })
  @ApiQuery({ name: "errors", required: false, type: Boolean })
  @ApiQuery({ name: "fieldDeviceId", required: false })
  @ApiQuery({ name: "q", required: false })
  @ApiQuery({ name: "offset", required: false })
  @ApiQuery({ name: "limit", required: false })
  @ZodResponse(200, objectPageSchema)
  async objects(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("mstpDeviceId") mstpDeviceId: string | undefined,
    @Query("type") type: string | undefined,
    @Query("plantId", optionalUuid) plantId: string | undefined,
    @Query("responsibility") responsibility: string | undefined,
    @Query("deviation") deviation: string | undefined,
    @Query("errors") errors: string | undefined,
    @Query("fieldDeviceId", optionalUuid) fieldDeviceId: string | undefined,
    @Query("q") query: string | undefined,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
    @Query("limit", new ParseIntPipe({ optional: true })) limit: number | undefined,
  ): Promise<Dto<typeof objectPageSchema>> {
    const filter = {
      mstpDeviceId: mstpParam(mstpDeviceId),
      type: typeParam(type),
      plantId,
      responsibility: responsibilityParam(responsibility),
      deviation: deviation === "true" ? true : undefined,
      errors: errors === "true",
      fieldDeviceIds: fieldDeviceId === undefined ? undefined : [fieldDeviceId],
      query,
    };
    const page = unwrap(
      await this.devices.objects(context, id, filter, {
        offset: Math.max(0, offset ?? 0),
        limit: Math.min(PAGE_LIMIT, Math.max(1, limit ?? 200)),
      }),
    );
    return { total: page.total, rows: page.rows.map(toObject) };
  }

  /** Massenbearbeitung (FA-514). */
  @Post("controllers/:id/objects/bulk")
  @HttpCode(200)
  @ZodResponse(200, bulkResultSchema)
  async bulk(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: bulkBody }) body: BulkBody,
  ): Promise<Dto<typeof bulkResultSchema>> {
    const { ids, versions, ...change } = body;
    if (ids.length !== versions.length) {
      throw apiError(400, "VALIDATION", "Zu jeder Objekt-ID wird eine Version benötigt.");
    }
    const selection = ids.map((objectId, index) => ({
      id: objectId,
      version: versions[index] ?? 0,
    }));
    return unwrap(await this.devices.bulk(context, id, selection, change));
  }

  @Get("field-devices/:id")
  @ZodResponse(200, deviceDetailSchema)
  async detail(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof deviceDetailSchema>> {
    return toDetail(unwrap(await this.devices.detail(context, id)));
  }

  /** «Alle speichern» für ein Gerät (FA-554). */
  @Put("field-devices/:id")
  @ZodResponse(200, createdDeviceSchema)
  async save(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: saveDeviceBody }) body: SaveDeviceBody,
  ): Promise<Dto<typeof createdDeviceSchema>> {
    const device = unwrap(await this.devices.save(context, id, body));
    return { id: device.id, version: device.version };
  }

  /** Duplizieren mit nächster Position (FA-512). */
  @Post("field-devices/:id/duplicate")
  @ZodResponse(201, createdDeviceSchema)
  async duplicate(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof createdDeviceSchema>> {
    const device = unwrap(await this.devices.duplicate(context, id));
    return { id: device.id, version: device.version };
  }

  /** Löschen (FA-513). */
  @Delete("field-devices/:id")
  @HttpCode(204)
  @ApiQuery({ name: "version", required: true })
  async remove(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("version", ParseIntPipe) version: number,
  ): Promise<void> {
    unwrap(await this.devices.remove(context, id, version));
  }

  /** Neue Vorlagenversion bewusst übernehmen (FA-405). */
  @Post("field-devices/:id/template-update")
  @HttpCode(200)
  @ZodResponse(200, createdDeviceSchema)
  async templateUpdate(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: versionBody }) body: VersionBody,
  ): Promise<Dto<typeof createdDeviceSchema>> {
    const device = unwrap(await this.devices.applyTemplateUpdate(context, id, body.version));
    return { id: device.id, version: device.version };
  }
}
