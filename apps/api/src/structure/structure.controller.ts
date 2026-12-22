import { networkFieldMessage } from "@infralink/domain";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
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
import type { BuildingGroupRow } from "./building-group.repository.ts";
import type { ControllerRow } from "./controller.repository.ts";
import type { IwsCodeRow } from "./iws-code.repository.ts";
import type { PlantRow, RoomRow } from "./plant.repository.ts";
import { ProjectService } from "./project.service.ts";
import type { ProjectView } from "./project.service.ts";
import {
  buildingGroupSchema,
  buildingGroupSummarySchema,
  cabinetDetailSchema,
  explorerSearchSchema,
  cabinetSchema,
  cabinetSummarySchema,
  changeIwsCodeBody,
  changedIwsCodeSchema,
  confirmBody,
  controllerSchema,
  createBuildingGroupBody,
  createCabinetBody,
  createControllerBody,
  createMstpBody,
  createPlantBody,
  createProjectBody,
  createRoomBody,
  iwsCodeBody,
  iwsCodeSchema,
  iwsImpactSchema,
  mstpSchema,
  plantSchema,
  projectSchema,
  projectStatusBody,
  renameMstpBody,
  renumberCabinetBody,
  renumberedPlantSchema,
  renumberPlantBody,
  roomSchema,
  roomDeviceSchema,
  savedControllerSchema,
  setIwsCodesBody,
  setPlantsBody,
  suggestionSchema,
  updateBuildingGroupBody,
  updateCabinetBody,
  updateControllerBody,
  updatePlantBody,
  updateProjectBody,
  updateRoomBody,
} from "./structure.schemas.ts";
import type {
  ChangeIwsCodeBody,
  ConfirmBody,
  CreateBuildingGroupBody,
  CreateCabinetBody,
  CreateControllerBody,
  CreateMstpBody,
  CreatePlantBody,
  CreateProjectBody,
  CreateRoomBody,
  IwsCodeBody,
  ProjectStatusBody,
  RenameMstpBody,
  RenumberCabinetBody,
  RenumberPlantBody,
  SetIwsCodesBody,
  SetPlantsBody,
  UpdateBuildingGroupBody,
  UpdateCabinetBody,
  UpdateControllerBody,
  UpdatePlantBody,
  UpdateProjectBody,
  UpdateRoomBody,
} from "./structure.schemas.ts";
import { StructureService } from "./structure.service.ts";
import type { ControllerSaved, StructureError } from "./structure.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;

/** Lesbare Meldungen zu Datenbankregeln, die nur der Server sicher prüfen kann. */
const CONSTRAINT_MESSAGES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    building_group_number_uq: "Diese Gebäudegruppe gibt es bereits.",
    iws_code_uq: "Diesen IWS-Code gibt es bereits.",
    control_cabinet_number_uq:
      "Diese Schaltschrank-Nr. gibt es in der Gebäudegruppe bereits (PR-09).",
    plant_code_uq: "Diese Anlagenummer gibt es in der Gebäudegruppe bereits.",
    sps_controller_instance_uq: "Diese Device Instance ist im Mandanten bereits vergeben (PR-09).",
    sps_controller_letter_uq: "Dieser Controller-Buchstabe ist im Schaltschrank bereits vergeben.",
    room_uq: "Dieses Raumkürzel gibt es in der Anlage bereits.",
    mstp_device_uq: "Dieses MS/TP-Gerät gibt es beim Controller bereits.",
    control_cabinet_iws_code_fk: "Der IWS-Code ist der Gebäudegruppe nicht zugeordnet.",
    controller_plant_plant_fk:
      "Ein Controller steuert nur Anlagen seines eigenen Schaltschranks (FA-208).",
    field_device_controller_plant_fk:
      "Die Anlage hat noch Feldgeräte dieses Controllers und lässt sich nicht entfernen.",
    project_dates_ck: "Das Enddatum liegt vor dem Start (FA-301).",
    sps_controller_device_name_uq:
      "Dieser Device Name ist im Mandanten schon vergeben. IWS-Zuordnung und GA-Kennung prüfen (PR-01).",
    bacnet_object_name_uq:
      "Ein Object Name ist im Mandanten schon vergeben. Die Änderung wurde zurückgesetzt (PR-01).",
  }),
);

function constraintMessage(constraint: string, fallback: string): string {
  return CONSTRAINT_MESSAGES.get(constraint) ?? fallback;
}

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: StructureError): never {
  switch (error.code) {
    case "FORBIDDEN":
      throw apiError(403, "FORBIDDEN", "Dafür fehlen Ihnen die Rechte.");
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "PLANT_DATABASE_LEADING":
      throw apiError(
        409,
        "PLANT_DATABASE_LEADING",
        "Bezeichnung und Anlagenstandort werden in der Anlagedatenbank gepflegt. Sie können eine lokale Notiz speichern.",
      );
    case "VERSION_CONFLICT":
      throw apiError(409, "VERSION_CONFLICT", "Der Datensatz wurde inzwischen geändert.");
    case "DUPLICATE":
      if (
        error.constraint === "sps_controller_device_name_uq" ||
        error.constraint === "bacnet_object_name_uq"
      ) {
        throw apiError(
          409,
          "PR-01",
          constraintMessage(error.constraint, "Der Name ist bereits vergeben (PR-01)."),
        );
      }
      throw apiError(
        409,
        error.constraint.endsWith("instance_uq") || error.constraint.endsWith("cabinet_number_uq")
          ? "PR-09"
          : "DUPLICATE",
        constraintMessage(error.constraint, "Diesen Eintrag gibt es bereits."),
      );
    case "INVALID_REFERENCE":
      throw apiError(
        409,
        error.constraint === "controller_plant_plant_fk" ? "FA-208" : "INVALID_REFERENCE",
        constraintMessage(
          error.constraint,
          "Ein verknüpfter Datensatz fehlt oder wird noch verwendet.",
        ),
      );
    case "CHECK_FAILED":
      throw apiError(
        422,
        "VALIDATION",
        constraintMessage(error.constraint, "Ein Wert liegt ausserhalb des erlaubten Bereichs."),
      );
    case "FA-304":
      throw apiError(
        409,
        "FA-304",
        `Der Schaltschrank ist bereits im aktiven Projekt «${error.project}».`,
      );
    case "PR-08":
      throw apiError(422, "PR-08", plantNumberMessage(error.reason));
    case "PR-09":
      throw apiError(
        409,
        "PR-09",
        error.reason === "instance-taken"
          ? "Diese Device Instance ist im Mandanten bereits vergeben; bitte eine freie manuell setzen."
          : "Die Device Instance liegt ausserhalb von 0–4'194'302; bitte manuell setzen.",
      );
    case "INVALID_VLAN":
      throw apiError(422, error.code, "VLAN-ID als ganze Zahl von 1 bis 4094 eingeben.");
    case "PR-10":
      throw apiError(422, "PR-10", networkFieldMessage(error.field));
    case "MSTP_PREVIEW_CHANGED":
      throw apiError(
        409,
        "MSTP_PREVIEW_CHANGED",
        "Die GA-Kennung ist nicht mehr aktuell. Bitte den neuen Vorschlag prüfen.",
      );
    case "NO_FREE_NUMBER":
      throw apiError(409, "NO_FREE_NUMBER", `Keine freie Nummer mehr (${error.scope}).`);
    case "IWS_REQUIRED":
      throw apiError(
        422,
        "IWS_REQUIRED",
        "Für den Vorschlag der Device Instance braucht der Schaltschrank einen IWS-Code.",
      );
    case "CONFIRMED":
      throw apiError(403, "CONFIRMED", "Bestätigte Nummern ändert nur der Bauherr (FA-204).");
    case "IWS_IN_USE":
      throw apiError(409, "IWS_IN_USE", "Ein Schaltschrank der Gruppe nutzt diesen IWS-Code noch.");
    case "IWS_HAS_OBJECTS":
      throw apiError(
        409,
        "IWS_HAS_OBJECTS",
        "Der Schaltschrank hat BACnet-Objekte; ohne IWS-Code liessen sich ihre Namen nicht bilden (PR-02).",
      );
    case "MEDIA_CABINET":
      throw apiError(
        409,
        "MEDIA_CABINET",
        "Ein Medienschrank behält die Nummer 6500 mit seinem Zusatz.",
      );
    case "SPECIAL_NUMBER":
      throw apiError(
        409,
        "SPECIAL_NUMBER",
        error.reason === "media-plant"
          ? "Die Anlage 6500 gehört nur in einen Medienschrank, und ein Medienschrank führt nur die Anlage 6500 (Nummerierungskatalog 4)."
          : "Der Schrank ohne Elektroschema behält die Nummer 0000 00.",
      );
    case "PLANT_ELSEWHERE":
      throw apiError(
        409,
        "PLANT_ELSEWHERE",
        `Diese Nummer trägt bereits eine Anlage im Schaltschrank ${error.cabinet}.`,
      );
    case "PROJECT_CLOSED":
      throw apiError(409, "PROJECT_CLOSED", "Das Projekt ist abgeschlossen.");
    case "LOCKED":
      throw apiError(
        423,
        "LOCKED",
        `Ein ausgewähltes Feldgerät wird von ${error.name || "einer anderen Person"} bearbeitet. Bitte Auswahl prüfen.`,
      );
    case "CONTROLLER_LOCKED":
      throw apiError(
        403,
        "CONTROLLER_LOCKED",
        "Der Controller ist in Prüfung, freigegeben oder abgenommen und damit gesperrt (Pflichtenheft 2.4).",
      );
    default:
      return error satisfies never;
  }
}

function plantNumberMessage(reason: "format" | "zero-digit" | "plant-type-range"): string {
  switch (reason) {
    case "format":
      return "Die Anlagenummer muss 7-stellig sein (PR-08).";
    case "zero-digit":
      return "Die Anlagenummer darf keine 0 enthalten (PR-08).";
    case "plant-type-range":
      return "Die Anlageart liegt in keinem gültigen Bereich des Katalogs (PR-08).";
    default:
      return reason satisfies never;
  }
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: StructureError },
): T {
  return result.ok ? result.value : httpError(result.error);
}

function toGroup(row: BuildingGroupRow): Dto<typeof buildingGroupSchema> {
  return buildingGroupSchema.parse(row);
}

function toIws(row: IwsCodeRow): Dto<typeof iwsCodeSchema> {
  return { id: row.id, letter: row.letter, number: row.number, version: row.version };
}

function toPlant(row: PlantRow): Dto<typeof plantSchema> {
  return plantSchema.parse(row);
}

function toRoom(row: RoomRow & { readonly code?: string }): Dto<typeof roomSchema> {
  return roomSchema.parse({
    ...row,
    code: row.code ?? `${row.kind}${String(row.index).padStart(2, "0")}`,
  });
}

function toController(row: ControllerRow): Dto<typeof controllerSchema> {
  return controllerSchema.parse(row);
}

function toSaved(saved: ControllerSaved): Dto<typeof savedControllerSchema> {
  return {
    controller: toController(saved.controller),
    gatewayOutsideSubnet: saved.gatewayOutsideSubnet,
  };
}

function toProject(view: ProjectView): Dto<typeof projectSchema> {
  return projectSchema.parse({ ...view, closedAt: view.closedAt?.toISOString() ?? null });
}

const projectQuery = new ParseUUIDPipe({ optional: true });

@ApiTags("Struktur")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class StructureController {
  constructor(private readonly structure: StructureService) {}

  /** Explorer, erste Ebene: Gebäudegruppen mit IWS-Codes und Zählern (FA-201, FA-551). */
  @Get("building-groups")
  @ApiQuery({ name: "projectId", required: false, schema: { type: "string", format: "uuid" } })
  @ZodResponse(200, z.array(buildingGroupSummarySchema))
  async buildingGroups(
    @CurrentTenant() context: TenantContext,
    @Query("projectId", projectQuery) projectId: string | undefined,
  ): Promise<ReadonlyArray<Dto<typeof buildingGroupSummarySchema>>> {
    const groups = await this.structure.listBuildingGroups(context, projectId);
    return groups.map((group) => buildingGroupSummarySchema.parse(group));
  }

  /** FA-201, FA-302. Höchstens 30 sichtbare Pfade, genaue Treffer zuerst. */
  @Get("structure/search")
  @ApiQuery({ name: "q", required: true, type: String })
  @ApiQuery({ name: "projectId", required: false, schema: { type: "string", format: "uuid" } })
  @ApiQuery({ name: "offset", required: false, type: Number })
  @ZodResponse(200, explorerSearchSchema)
  async search(
    @CurrentTenant() context: TenantContext,
    @Query("q") query: string,
    @Query("projectId", projectQuery) projectId: string | undefined,
    @Query("offset", new ParseIntPipe({ optional: true })) offset: number | undefined,
  ): Promise<Dto<typeof explorerSearchSchema>> {
    const parsed = z.string().trim().min(1).max(200).safeParse(query);
    if (!parsed.success) {
      throw apiError(400, "INVALID_SEARCH", "Einen Suchbegriff mit 1 bis 200 Zeichen eingeben.");
    }
    return explorerSearchSchema.parse(
      await this.structure.search(context, parsed.data, projectId, Math.max(0, offset ?? 0)),
    );
  }

  @Post("building-groups")
  @ZodResponse(201, buildingGroupSchema)
  async createBuildingGroup(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: createBuildingGroupBody }) body: CreateBuildingGroupBody,
  ): Promise<Dto<typeof buildingGroupSchema>> {
    const { iwsCodeIds, ...values } = body;
    return toGroup(unwrap(await this.structure.createBuildingGroup(context, values, iwsCodeIds)));
  }

  @Patch("building-groups/:id")
  @ZodResponse(200, buildingGroupSchema)
  async updateBuildingGroup(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateBuildingGroupBody }) body: UpdateBuildingGroupBody,
  ): Promise<Dto<typeof buildingGroupSchema>> {
    const { version, iwsCodeIds, ...values } = body;
    return toGroup(
      unwrap(await this.structure.updateBuildingGroup(context, id, version, values, iwsCodeIds)),
    );
  }

  /** IWS-Codes der Gebäudegruppe setzen (n:m, FA-201). */
  @Put("building-groups/:id/iws-codes")
  @HttpCode(204)
  async setIwsCodes(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: setIwsCodesBody }) body: SetIwsCodesBody,
  ): Promise<void> {
    unwrap(await this.structure.setBuildingGroupIws(context, id, body.version, body.iwsCodeIds));
  }

  /** Nächste freie Anlage- und Schaltschrank-Nr. (FA-203). */
  @Get("building-groups/:id/suggestions")
  @ApiQuery({
    name: "plantType",
    required: true,
    schema: { type: "integer", minimum: 11, maximum: 99 },
  })
  @ZodResponse(200, suggestionSchema)
  async suggestions(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("plantType", ParseIntPipe) plantType: number,
  ): Promise<Dto<typeof suggestionSchema>> {
    if (!/^[1-9]{2}$/.test(String(plantType))) {
      throw apiError(422, "VALIDATION", "Die Anlageart hat zwei Ziffern 1–9, z. B. 21.");
    }
    return unwrap(await this.structure.suggest(context, id, plantType));
  }

  /** Explorer, zweite Ebene: sichtbare Schaltschränke der Gruppe, optional nur eines Projekts (FA-302). */
  @Get("building-groups/:id/cabinets")
  @ApiQuery({ name: "projectId", required: false, schema: { type: "string", format: "uuid" } })
  @ZodResponse(200, z.array(cabinetSummarySchema))
  async cabinets(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("projectId", projectQuery) projectId: string | undefined,
  ): Promise<ReadonlyArray<Dto<typeof cabinetSummarySchema>>> {
    const rows = unwrap(await this.structure.listCabinets(context, id, projectId));
    return rows.map((row) => cabinetSummarySchema.parse(row));
  }

  @Post("building-groups/:id/cabinets")
  @ZodResponse(201, cabinetSchema)
  async createCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createCabinetBody }) body: CreateCabinetBody,
  ): Promise<Dto<typeof cabinetSchema>> {
    const created = unwrap(await this.structure.createCabinet(context, id, body));
    return this.cabinetDto(context, created.id);
  }

  @Get("iws-codes")
  @ZodResponse(200, z.array(iwsCodeSchema))
  async iwsCodes(
    @CurrentTenant() context: TenantContext,
  ): Promise<ReadonlyArray<Dto<typeof iwsCodeSchema>>> {
    return (await this.structure.listIwsCodes(context)).map(toIws);
  }

  @Post("iws-codes")
  @ZodResponse(201, iwsCodeSchema)
  async createIwsCode(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: iwsCodeBody }) body: IwsCodeBody,
  ): Promise<Dto<typeof iwsCodeSchema>> {
    return toIws(unwrap(await this.structure.createIwsCode(context, body)));
  }

  /** Wirkung der Korrektur über alle betroffenen Schaltschränke, nur für die Stammdatenpflege. */
  @Get("iws-codes/:id/impact")
  @ZodResponse(200, iwsImpactSchema)
  async iwsImpact(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof iwsImpactSchema>> {
    return unwrap(await this.structure.iwsImpact(context, id));
  }

  /** IWS-Code ändern; abhängige Objektnamen werden umbenannt (FA-201, FA-204). */
  @Patch("iws-codes/:id")
  @ZodResponse(200, changedIwsCodeSchema)
  async changeIwsCode(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: changeIwsCodeBody }) body: ChangeIwsCodeBody,
  ): Promise<Dto<typeof changedIwsCodeSchema>> {
    const { version, ...values } = body;
    const changed = unwrap(await this.structure.changeIwsCode(context, id, version, values));
    return {
      iwsCode: toIws(changed.iwsCode),
      renamed: changed.rename.renamed,
      skipped: [...changed.rename.skipped],
    };
  }

  /** Schaltschrank mit Anlagen, Controllern, MS/TP-Geräten, Device Names und Zählern. */
  @Get("cabinets/:id")
  @ZodResponse(200, cabinetDetailSchema)
  async cabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof cabinetDetailSchema>> {
    const detail = unwrap(await this.structure.cabinet(context, id));
    return cabinetDetailSchema.parse({
      ...detail,
      iwsCode: detail.iwsCode === undefined ? null : toIws(detail.iwsCode),
      controllers: detail.controllers.map((row) => ({
        ...row,
        deviceName: row.deviceName ?? null,
      })),
    });
  }

  private async cabinetDto(context: TenantContext, id: string): Promise<Dto<typeof cabinetSchema>> {
    const detail = unwrap(await this.structure.cabinet(context, id));
    return cabinetSchema.parse(detail);
  }

  @Patch("cabinets/:id")
  @ZodResponse(200, cabinetSchema)
  async updateCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateCabinetBody }) body: UpdateCabinetBody,
  ): Promise<Dto<typeof cabinetSchema>> {
    const { version, ...values } = body;
    unwrap(await this.structure.updateCabinet(context, id, version, values));
    return this.cabinetDto(context, id);
  }

  /** Provisorische Schaltschrank-Nr. ändern (FA-204). */
  @Post("cabinets/:id/number")
  @HttpCode(200)
  @ZodResponse(200, cabinetSchema)
  async renumberCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: renumberCabinetBody }) body: RenumberCabinetBody,
  ): Promise<Dto<typeof cabinetSchema>> {
    unwrap(
      await this.structure.renumberCabinet(
        context,
        id,
        body.version,
        body.firstPlant,
        body.withPlant,
      ),
    );
    return this.cabinetDto(context, id);
  }

  @Post("cabinets/:id/confirm")
  @HttpCode(200)
  @ZodResponse(200, cabinetSchema)
  async confirmCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: confirmBody }) body: ConfirmBody,
  ): Promise<Dto<typeof cabinetSchema>> {
    unwrap(await this.structure.confirmCabinet(context, id, body.version));
    return this.cabinetDto(context, id);
  }

  @Post("cabinets/:id/plants")
  @ZodResponse(201, plantSchema)
  async createPlant(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createPlantBody }) body: CreatePlantBody,
  ): Promise<Dto<typeof plantSchema>> {
    return toPlant(unwrap(await this.structure.createPlant(context, id, body)));
  }

  @Patch("plants/:id")
  @ZodResponse(200, plantSchema)
  async updatePlant(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updatePlantBody }) body: UpdatePlantBody,
  ): Promise<Dto<typeof plantSchema>> {
    const { version, ...values } = body;
    return toPlant(unwrap(await this.structure.updatePlant(context, id, version, values)));
  }

  /** Anlagenummer ändern; Objektnamen der Anlage werden umbenannt (FA-204). */
  @Post("plants/:id/number")
  @HttpCode(200)
  @ZodResponse(200, renumberedPlantSchema)
  async renumberPlant(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: renumberPlantBody }) body: RenumberPlantBody,
  ): Promise<Dto<typeof renumberedPlantSchema>> {
    const result = unwrap(
      await this.structure.renumberPlant(context, id, body.version, body.code, body.withCabinet),
    );
    return {
      plant: toPlant(result.plant),
      renamed: result.rename.renamed,
      skipped: [...result.rename.skipped],
      cabinetRenumbered: result.cabinetRenumbered,
    };
  }

  @Post("plants/:id/confirm")
  @HttpCode(200)
  @ZodResponse(200, plantSchema)
  async confirmPlant(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: confirmBody }) body: ConfirmBody,
  ): Promise<Dto<typeof plantSchema>> {
    return toPlant(unwrap(await this.structure.confirmPlant(context, id, body.version)));
  }

  @Get("plants/:id/rooms")
  @ZodResponse(200, z.array(roomSchema))
  async rooms(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ReadonlyArray<Dto<typeof roomSchema>>> {
    return unwrap(await this.structure.listRooms(context, id)).map(toRoom);
  }

  /** Neuer Raum bzw. neue Zone mit nächstem freiem Kürzel (FA-210). */
  @Post("plants/:id/rooms")
  @ZodResponse(201, roomSchema)
  async createRoom(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createRoomBody }) body: CreateRoomBody,
  ): Promise<Dto<typeof roomSchema>> {
    return toRoom(unwrap(await this.structure.createRoom(context, id, body)));
  }

  @Get("rooms/:id/devices")
  @ZodResponse(200, z.array(roomDeviceSchema))
  async roomDevices(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ReadonlyArray<Dto<typeof roomDeviceSchema>>> {
    return unwrap(await this.structure.roomDevices(context, id));
  }

  @Patch("rooms/:id")
  @ZodResponse(200, roomSchema)
  async updateRoom(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateRoomBody }) body: UpdateRoomBody,
  ): Promise<Dto<typeof roomSchema>> {
    const { version, devices, ...values } = body;
    return toRoom(unwrap(await this.structure.updateRoom(context, id, version, values, devices)));
  }

  /** Controller mit automatischem Buchstaben und vorgeschlagener Device Instance (FA-205 bis FA-207). */
  @Post("cabinets/:id/controllers")
  @ZodResponse(201, savedControllerSchema)
  async createController(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createControllerBody }) body: CreateControllerBody,
  ): Promise<Dto<typeof savedControllerSchema>> {
    return toSaved(unwrap(await this.structure.createController(context, id, body)));
  }

  @Patch("controllers/:id")
  @ZodResponse(200, savedControllerSchema)
  async updateController(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateControllerBody }) body: UpdateControllerBody,
  ): Promise<Dto<typeof savedControllerSchema>> {
    const { version, ...values } = body;
    return toSaved(unwrap(await this.structure.updateController(context, id, version, values)));
  }

  /** Gesteuerte Anlagen, nur aus dem eigenen Schaltschrank (FA-208). */
  @Put("controllers/:id/plants")
  @HttpCode(204)
  async setControllerPlants(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: setPlantsBody }) body: SetPlantsBody,
  ): Promise<void> {
    unwrap(await this.structure.setControllerPlants(context, id, body.version, body.plantIds));
  }

  /** MS/TP-Gerät mit nächstem 2. Buchstaben (FA-209). */
  @Post("controllers/:id/mstp-devices")
  @ZodResponse(201, mstpSchema)
  async createMstp(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createMstpBody }) body: CreateMstpBody,
  ): Promise<Dto<typeof mstpSchema>> {
    return mstpSchema.parse(
      unwrap(await this.structure.createMstp(context, id, body.name, body.expectedGaDevice)),
    );
  }

  @Patch("mstp-devices/:id")
  @ZodResponse(200, mstpSchema)
  async renameMstp(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: renameMstpBody }) body: RenameMstpBody,
  ): Promise<Dto<typeof mstpSchema>> {
    return mstpSchema.parse(
      unwrap(await this.structure.renameMstp(context, id, body.version, body.name)),
    );
  }
}

@ApiTags("Projekte")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller("projects")
export class ProjectController {
  constructor(private readonly projects: ProjectService) {}

  @Get()
  @ZodResponse(200, z.array(projectSchema))
  async list(
    @CurrentTenant() context: TenantContext,
  ): Promise<ReadonlyArray<Dto<typeof projectSchema>>> {
    return (await this.projects.list(context)).map(toProject);
  }

  /** Projekt mit Name, Zeitraum und Phase (FA-301). */
  @Post()
  @ZodResponse(201, projectSchema)
  async create(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: createProjectBody }) body: CreateProjectBody,
  ): Promise<Dto<typeof projectSchema>> {
    return toProject(unwrap(await this.projects.create(context, body)));
  }

  @Get(":id")
  @ZodResponse(200, projectSchema)
  async get(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof projectSchema>> {
    return toProject(unwrap(await this.projects.get(context, id)));
  }

  @Patch(":id")
  @ZodResponse(200, projectSchema)
  async update(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateProjectBody }) body: UpdateProjectBody,
  ): Promise<Dto<typeof projectSchema>> {
    const { version, ...values } = body;
    return toProject(unwrap(await this.projects.update(context, id, version, values)));
  }

  /** Abschliessen gibt die Schaltschränke für andere Projekte frei (FA-304). */
  @Post(":id/close")
  @HttpCode(200)
  @ZodResponse(200, projectSchema)
  async close(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: projectStatusBody }) body: ProjectStatusBody,
  ): Promise<Dto<typeof projectSchema>> {
    return toProject(
      unwrap(await this.projects.update(context, id, body.version, { status: "closed" })),
    );
  }

  /** Wiedereröffnen; liegt ein Schaltschrank inzwischen in einem anderen offenen Projekt, gilt FA-304. */
  @Post(":id/reopen")
  @HttpCode(200)
  @ZodResponse(200, projectSchema)
  async reopen(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: projectStatusBody }) body: ProjectStatusBody,
  ): Promise<Dto<typeof projectSchema>> {
    return toProject(
      unwrap(await this.projects.update(context, id, body.version, { status: "open" })),
    );
  }

  /** Schaltschrank zuweisen (FA-302, FA-304). */
  @Put(":id/cabinets/:cabinetId")
  @HttpCode(204)
  async addCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("cabinetId", ParseUUIDPipe) cabinetId: string,
  ): Promise<void> {
    unwrap(await this.projects.addCabinet(context, id, cabinetId));
  }

  @Delete(":id/cabinets/:cabinetId")
  @HttpCode(204)
  async removeCabinet(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("cabinetId", ParseUUIDPipe) cabinetId: string,
  ): Promise<void> {
    unwrap(await this.projects.removeCabinet(context, id, cabinetId));
  }
}
