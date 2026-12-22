import type {
  CabinetAssignment,
  ControllerStatus,
  IwsCode,
  NamingScheme,
  NumberStatus,
  NumberingError,
  PlantCodeRange,
  Result,
  RoomKind,
} from "@infralink/domain";
import {
  buildDeviceName,
  cabinetRole,
  canEditMasterData,
  canEditStructure,
  canManageProjects,
  controllerPermissions,
  canViewCabinet,
  err,
  formatCabinetNumber,
  formatIwsSegment,
  lowerThanFirstPlant,
  formatGaDevice,
  formatRoomCode,
  isValidDeviceInstance,
  normalizeNetworkField,
  normalizeVlan,
  normalizeNetwork,
  ok,
  suggestControllerLetter,
  suggestMstpDevice,
  suggestDeviceInstance,
  suggestMediaCabinetSuffix,
  suggestPlantCode,
  suggestRoomIndex,
  validatePlantNumber,
  checkPlantInCabinet,
  MEDIA_PLANT_CODE,
  NO_SCHEMA_CABINET,
  isLocked,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { recordChange, withCollapsedEvents } from "../db/change-log.ts";
import { cabinetVisibility } from "../db/visibility.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { inTenantResult, inTenantTransaction } from "../db/tenant-transactions.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { Actor } from "./actor.ts";
import {
  BuildingGroupIwsRepository,
  BuildingGroupRepository,
} from "./building-group.repository.ts";
import type { BuildingGroupRow, BuildingGroupWithIws } from "./building-group.repository.ts";
import { CabinetRepository } from "./cabinet.repository.ts";
import type { CabinetRow } from "./cabinet.repository.ts";
import { CatalogRangeRepository } from "./catalog-ranges.repository.ts";
import { ControllerRepository, MstpRepository } from "./controller.repository.ts";
import type { ControllerHeader, ControllerRow, MstpRow } from "./controller.repository.ts";
import { CountsRepository, countsOf } from "./counts.repository.ts";
import type { Counts } from "./counts.repository.ts";
import { IwsCodeRepository } from "./iws-code.repository.ts";
import type { IwsCodeRow } from "./iws-code.repository.ts";
import { ObjectNameRepository } from "./object-names.repository.ts";
import type { RenameOutcome } from "./object-names.repository.ts";
import { PlantRepository, RoomRepository } from "./plant.repository.ts";
import type { PlantRow, RoomRow } from "./plant.repository.ts";
import { ProjectRepository } from "./project.repository.ts";

/** Erwartbare Fehler der Struktur; der Controller übersetzt sie in HTTP (AGENTS.md). */
export type StructureError =
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE"; readonly constraint: string }
  | { readonly code: "INVALID_REFERENCE"; readonly constraint: string }
  | { readonly code: "CHECK_FAILED"; readonly constraint: string }
  | { readonly code: "FA-304"; readonly project: string }
  | { readonly code: "PR-08"; readonly reason: "format" | "zero-digit" | "plant-type-range" }
  | { readonly code: "INVALID_VLAN" }
  | { readonly code: "MSTP_PREVIEW_CHANGED" }
  | { readonly code: "PR-09"; readonly reason: "instance-taken" | "out-of-range" }
  | {
      readonly code: "PR-10";
      readonly field: "ipAddress" | "subnetMask" | "gateway";
      readonly value: string;
    }
  | { readonly code: "NO_FREE_NUMBER"; readonly scope: string }
  | { readonly code: "IWS_REQUIRED" }
  | { readonly code: "CONFIRMED" }
  | { readonly code: "PROJECT_CLOSED" }
  | { readonly code: "IWS_IN_USE" }
  | { readonly code: "IWS_HAS_OBJECTS" }
  | { readonly code: "MEDIA_CABINET" }
  | { readonly code: "SPECIAL_NUMBER"; readonly reason: "media-plant" | "no-schema" }
  | { readonly code: "PLANT_DATABASE_LEADING" }
  | { readonly code: "PLANT_ELSEWHERE"; readonly cabinet: string }
  /** In Prüfung, freigegeben oder abgenommen: für alle gesperrt (Pflichtenheft 2.4). */
  | { readonly code: "LOCKED"; readonly name: string }
  | { readonly code: "CONTROLLER_LOCKED" };

type RoomDevice = {
  readonly id: string;
  readonly version: number;
  readonly gaDevice: string;
  readonly tag: string;
  readonly roomNumber: string | null;
  readonly unverifiedRoomNumber: string | null;
  readonly mountingLocation: string | null;
  readonly textIndividual: string | null;
  readonly canEdit: boolean;
  readonly lockedBy: string | null;
};

const FORBIDDEN = { code: "FORBIDDEN" } as const;
const NOTHING_RENAMED: RenameOutcome = { renamed: 0, skipped: [] };
const NOT_FOUND = { code: "NOT_FOUND" } as const;

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function fromWrite(error: WriteError): StructureError {
  return error;
}

/** Keine Stelle 0 und 7-stellig; ohne veröffentlichten Katalog gilt jeder Code 1111–9999 als Bereich. */
const FORMAT_ONLY: ReadonlyArray<PlantCodeRange> = [{ from: 1000, to: 9999 }];

export type CabinetSummary = CabinetRow & {
  readonly number: string;
  readonly counts: Counts;
  readonly canEdit: boolean;
};

export type BuildingGroupSummary = BuildingGroupWithIws & {
  readonly cabinetCount: number;
  readonly counts: Counts;
};

type SearchHit = {
  readonly cabinetId: string;
  readonly number: string;
  readonly cabinetName: string;
  readonly groupName: string;
  readonly iws: string | null;
  readonly gaDevice: string | null;
  readonly deviceName: string | null;
  readonly description: string;
  readonly ipAddress: string;
};

type ControllerView = ControllerRow &
  ReturnType<typeof controllerPermissions> & {
    readonly deviceName: string | undefined;
    readonly plantIds: ReadonlyArray<string>;
    readonly plantCounts: ReadonlyArray<
      Counts & { readonly plantId: string; readonly direct: Counts }
    >;
    readonly counts: Counts;
    readonly mstpDevices: ReadonlyArray<MstpView & { readonly counts: Counts }>;
  };

export type CabinetDetail = CabinetSummary & {
  readonly canOpenObjectLists: boolean;
  readonly hasB5Reference: boolean;
  readonly controllerSuggestion: {
    readonly letter: string;
    readonly deviceName: string | null;
    readonly deviceInstance: number | null;
    readonly instanceTaken: boolean;
  } | null;
  readonly buildingGroup: BuildingGroupRow;
  readonly iwsCode: IwsCodeRow | undefined;
  readonly plants: ReadonlyArray<PlantRow & { readonly number: string; readonly counts: Counts }>;
  readonly controllers: ReadonlyArray<ControllerView>;
};

type RenumberedPlant = {
  readonly plant: PlantRow;
  readonly rename: RenameOutcome;
  /** Die Schaltschrank-Nr. ist mitgegangen, weil es die erste Anlage war. */
  readonly cabinetRenumbered: boolean;
};

export type Suggestions = {
  readonly plantCode: number;
  readonly cabinetNumber: string;
};

export type ControllerInput = {
  readonly description: string;
  readonly location: string;
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly gateway: string;
  readonly vlan: string | null;
  readonly deviceInstance?: number;
};

export type ControllerSaved = {
  readonly controller: ControllerRow;
  /** Gateway ausserhalb des Subnetzes ist eine Warnung, kein Fehler (PR-10). */
  readonly gatewayOutsideSubnet: boolean;
};

type CabinetAccess = {
  readonly cabinet: CabinetRow;
  readonly assignments: ReadonlyArray<CabinetAssignment>;
};

/** FA-204, FA-210 · Strukturänderungen prüfen alle betroffenen SPS. */
function canEditControllerStructure(
  context: TenantContext,
  assignments: ReadonlyArray<CabinetAssignment>,
  states: ReadonlyArray<{ readonly status: ControllerStatus }>,
): Result<undefined, StructureError> {
  if (states.some(({ status }) => isLocked(status))) {
    return err({ code: "CONTROLLER_LOCKED" });
  }
  if (
    states.some(
      ({ status }) => !controllerPermissions(context.member, assignments, status).canEditStructure,
    )
  ) {
    return err(FORBIDDEN);
  }
  return ok(undefined);
}

type MstpView = MstpRow & { readonly gaDevice: string };

/** GA-Gerät eines MS/TP-Geräts, z. B. ABA (FA-209). */
function withGaDevice(row: MstpRow, controllerLetter: string): MstpView {
  const ga = formatGaDevice(controllerLetter, row.letter, row.deviceTypeLetter);
  return { ...row, gaDevice: ga.ok ? ga.value : "" };
}

function sum(values: Iterable<Counts>): Counts {
  let fieldDevices = 0;
  let objects = 0;
  for (const value of values) {
    fieldDevices += value.fieldDevices;
    objects += value.objects;
  }
  return { fieldDevices, objects };
}

function plantNumber(group: number, code: number): string {
  return `${String(group).padStart(3, "0")} ${code}`;
}

function numberingError(error: NumberingError): StructureError {
  return { code: "NO_FREE_NUMBER", scope: error.scope };
}

/** Kopfdaten normieren; leere Felder bleiben leer, bis PR-17 sie in Phase 5 verlangt (FA-207, PR-10). */
function normalizeHeader(
  input: ControllerInput,
  previousVlan?: string | null,
): Result<
  { readonly header: ControllerHeader; readonly gatewayOutsideSubnet: boolean },
  StructureError
> {
  const vlan = normalizeVlan(input.vlan, previousVlan);
  if (!vlan.ok) {
    return vlan;
  }
  const trimmed = {
    ipAddress: input.ipAddress.trim(),
    subnetMask: input.subnetMask.trim(),
    gateway: input.gateway.trim(),
  };
  const base = {
    description: input.description.trim(),
    location: input.location.trim(),
    vlan: vlan.value,
  };
  if (trimmed.ipAddress !== "" && trimmed.subnetMask !== "" && trimmed.gateway !== "") {
    const network = normalizeNetwork(trimmed);
    if (!network.ok) {
      return err({ code: "PR-10", field: network.error.field, value: network.error.value });
    }
    const { gatewayOutsideSubnet, ...addresses } = network.value;
    return ok({ header: { ...base, ...addresses }, gatewayOutsideSubnet });
  }
  const fields = ["ipAddress", "subnetMask", "gateway"] as const;
  const normalized = { ipAddress: "", subnetMask: "", gateway: "" };
  for (const field of fields) {
    const value = trimmed[field];
    if (value !== "") {
      const ip = normalizeNetworkField(field, value);
      if (!ip.ok) {
        return err({ code: "PR-10", field, value });
      }
      normalized[field] = ip.value;
    }
  }
  return ok({ header: { ...base, ...normalized }, gatewayOutsideSubnet: false });
}

/**
 * Struktur aus Gebäudegruppen, IWS-Codes, Schaltschränken, Anlagen, Räumen, Controllern und MS/TP-Geräten
 * (Pflichtenheft 3.3, FA-201 bis FA-210, FA-551). Rechte über `packages/domain`, serverseitig bei jedem Zugriff.
 */
@Injectable()
export class StructureService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly groups: BuildingGroupRepository,
    private readonly groupIws: BuildingGroupIwsRepository,
    private readonly iwsCodes: IwsCodeRepository,
    private readonly cabinets: CabinetRepository,
    private readonly plants: PlantRepository,
    private readonly rooms: RoomRepository,
    private readonly devices: FieldDeviceRepository,
    private readonly locks: LockRepository,
    private readonly controllers: ControllerRepository,
    private readonly mstp: MstpRepository,
    private readonly projects: ProjectRepository,
    private readonly counts: CountsRepository,
    private readonly names: ObjectNameRepository,
    private readonly ranges: CatalogRangeRepository,
  ) {}

  private transaction<T>(context: TenantContext, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return inTenantTransaction(this.database.db, context.tenantId, work);
  }

  /** Schreibende Arbeit: ein Fehlerresultat rollt alles zurück, auch Audit und Outbox. */
  private write<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, StructureError>>,
  ): Promise<Result<T, StructureError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  // ── Sichtbarkeit und Rechte ──────────────────────────────────────────────

  private async access(
    tx: TenantTx,
    context: TenantContext,
    cabinet: CabinetRow | undefined,
  ): Promise<Result<CabinetAccess, StructureError>> {
    if (cabinet === undefined) {
      return err(NOT_FOUND);
    }
    const assignments =
      (await this.projects.assignmentsFor(tx, context, [cabinet.id])).get(cabinet.id) ?? [];
    // Wer den Schaltschrank nicht sehen darf, erfährt auch nicht, dass es ihn gibt.
    return canViewCabinet(context.member, assignments)
      ? ok({ cabinet, assignments })
      : err(NOT_FOUND);
  }

  private async editable(
    tx: TenantTx,
    context: TenantContext,
    cabinet: CabinetRow | undefined,
  ): Promise<Result<CabinetRow, StructureError>> {
    const access = await this.access(tx, context, cabinet);
    if (!access.ok) {
      return access;
    }
    return canEditStructure(context.member, access.value.assignments)
      ? ok(access.value.cabinet)
      : err(FORBIDDEN);
  }

  /** Bestätigte Nummern ändert nur der Bauherr (FA-204). */
  private numberChangeAllowed(context: TenantContext, status: NumberStatus): boolean {
    return status === "provisional" || canEditMasterData(context.member);
  }

  /** Auch wenn ein Schrank in mehreren Projekten liegt, darf ein fremder Projektfilter
   * dessen Zuordnungen nicht offenlegen (FA-104, FA-302). */
  private async projectCabinets(tx: TenantTx, context: TenantContext, projectId: string) {
    if (
      !canManageProjects(context.member) &&
      !(await this.projects.idsOfMember(tx, context.userId)).includes(projectId)
    ) {
      return [];
    }
    return this.projects.cabinetIds(tx, projectId);
  }

  private async visibleCabinets(
    tx: TenantTx,
    context: TenantContext,
    rows: ReadonlyArray<CabinetRow>,
    projectId: string | undefined,
  ): Promise<ReadonlyArray<{ readonly row: CabinetRow; readonly canEdit: boolean }>> {
    const ids = rows.map((row) => row.id);
    // Der Bauherr sieht und bearbeitet alles; die Zuweisungen braucht es nur für andere (FA-104).
    const assignments = canEditMasterData(context.member)
      ? new Map<string, ReadonlyArray<CabinetAssignment>>()
      : await this.projects.assignmentsFor(tx, context, ids);
    const inProject =
      projectId === undefined
        ? undefined
        : new Set(await this.projectCabinets(tx, context, projectId));
    return rows.flatMap((row) => {
      const own = assignments.get(row.id) ?? [];
      if (
        !canViewCabinet(context.member, own) ||
        (inProject !== undefined && !inProject.has(row.id))
      ) {
        return [];
      }
      return [{ row, canEdit: canEditStructure(context.member, own) }];
    });
  }

  // ── Gebäudegruppen und IWS-Codes (FA-201) ────────────────────────────────

  /** FA-201, FA-302. Nur erlaubte Zeilen lesen, dann dieselbe Namensbildung wie im Schrank anwenden. */
  async search(
    context: TenantContext,
    term: string,
    projectId: string | undefined,
    offset: number,
  ) {
    return this.transaction(context, async (tx) => {
      const ids =
        projectId !== undefined
          ? await this.projectCabinets(tx, context, projectId)
          : canManageProjects(context.member)
            ? undefined
            : await this.projects.cabinetIdsOfMember(tx, context.userId);
      const rows = await this.cabinets.explorerRows(tx, context.tenantId, ids);
      const scheme = await this.names.namingScheme(tx, context.tenantId);
      const exact: Array<SearchHit> = [];
      const partial: Array<SearchHit> = [];
      const needle = term.toLowerCase();
      const add = (hit: SearchHit, values: ReadonlyArray<string>) => {
        const keys = values.map((v) => v.toLowerCase());
        if (keys.includes(needle)) {
          exact.push(hit);
        } else if (keys.some((key) => key.includes(needle))) {
          partial.push(hit);
        }
      };
      let lastCabinet: string | undefined;
      let lastController: string | undefined;
      for (const row of rows) {
        const { cabinetId, cabinetName, groupName, controller, iws, bus } = row;
        const number = formatCabinetNumber(row);
        const common = {
          cabinetId,
          cabinetName,
          groupName,
          number,
          iws: iws ? iws.letter + iws.number : null,
        };
        if (cabinetId !== lastCabinet) {
          lastCabinet = cabinetId;
          const code = iws && formatIwsSegment(iws);
          add({ ...common, gaDevice: null, deviceName: null, description: "", ipAddress: "" }, [
            cabinetName,
            number,
            number.replaceAll(" ", "_"),
            number.replaceAll(" ", ""),
            common.iws ?? "",
            code?.ok ? code.value : "",
          ]);
        }
        if (!controller) {
          continue;
        }
        const sheet = (child: typeof bus) => {
          const ga = formatGaDevice(controller.letter, child?.letter, child?.deviceTypeLetter);
          if (!ga.ok) {
            return;
          }
          const deviceName =
            this.deviceName(
              scheme,
              iws ?? undefined,
              row.buildingGroup,
              row.firstPlant,
              controller.letter,
              child ?? undefined,
            ) ?? null;
          const description = child?.name ?? controller.description;
          const ipAddress = child ? "" : controller.ipAddress;
          add({ ...common, gaDevice: ga.value, deviceName, description, ipAddress }, [
            ga.value,
            deviceName ?? "",
            description,
            ipAddress,
          ]);
        };
        if (controller.id !== lastController) {
          lastController = controller.id;
          sheet(null);
        }
        if (bus) {
          sheet(bus);
        }
      }
      const all = [...exact, ...partial];
      const page = all.slice(offset, offset + 30);
      // FA-302: Zugang zu einem abgeschlossenen Projekt reicht für die Struktur.
      // Für die Objektlisten gilt dieselbe Rolle wie beim Abruf der Feldgeräte.
      const assignments = canManageProjects(context.member)
        ? undefined
        : await this.projects.assignmentsFor(tx, context, [
            ...new Set(page.map((row) => row.cabinetId)),
          ]);
      return {
        total: all.length,
        entries: page.map((row) => ({
          ...row,
          canOpenObjectLists:
            cabinetRole(context.member, assignments?.get(row.cabinetId) ?? []) !== undefined,
        })),
      };
    });
  }

  async listBuildingGroups(
    context: TenantContext,
    projectId: string | undefined,
  ): Promise<ReadonlyArray<BuildingGroupSummary>> {
    return this.transaction(context, async (tx) => {
      const groups = await this.groupIws.listWithIws(tx);
      const allCabinets = await this.cabinets.listAll(tx);
      const visible = await this.visibleCabinets(tx, context, allCabinets, projectId);
      const counts = await this.counts.perCabinet(
        tx,
        visible.map((entry) => entry.row.id),
        context.tenantId,
      );
      const owner = canEditMasterData(context.member) && projectId === undefined;
      return groups.flatMap((group) => {
        const own = visible.filter((entry) => entry.row.buildingGroupId === group.id);
        // Planer und Unternehmer sehen nur Gruppen mit Schaltschränken ihrer Projekte (FA-302).
        if (!owner && own.length === 0) {
          return [];
        }
        return [
          {
            ...group,
            cabinetCount: own.length,
            counts: sum(own.map((entry) => countsOf(counts, entry.row.id))),
          },
        ];
      });
    });
  }

  async createBuildingGroup(
    context: TenantContext,
    values: { readonly number: number; readonly name: string; readonly sector: string | null },
    iwsCodeIds: ReadonlyArray<string> | undefined,
  ): Promise<Result<BuildingGroupRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const created = await this.groups.create(tx, actorOf(context), values);
      if (!created.ok) {
        return created.error.code === "DUPLICATE"
          ? err({ code: "DUPLICATE", constraint: "building_group_number_uq" })
          : err(fromWrite({ code: "NOT_FOUND" }));
      }
      // Gruppe und IWS-Codes in einer Transaktion: scheitert die Zuordnung, entsteht auch keine Gruppe.
      return this.linkIws(tx, context, created.value, iwsCodeIds, "reuse-version");
    });
  }

  async updateBuildingGroup(
    context: TenantContext,
    id: string,
    version: number,
    values: { readonly name: string; readonly sector: string | null },
    iwsCodeIds: ReadonlyArray<string> | undefined,
  ): Promise<Result<BuildingGroupRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const updated = await this.groupIws.update(tx, actorOf(context), id, version, values);
      if (!updated.ok) {
        return err(fromWrite(updated.error));
      }
      return this.linkIws(
        tx,
        context,
        updated.value,
        iwsCodeIds,
        updated.value.version === version ? "advance-version" : "reuse-version",
      );
    });
  }

  private async linkIws(
    tx: TenantTx,
    context: TenantContext,
    group: BuildingGroupRow,
    iwsCodeIds: ReadonlyArray<string> | undefined,
    mode: "advance-version" | "reuse-version",
  ): Promise<Result<BuildingGroupRow, StructureError>> {
    if (iwsCodeIds === undefined) {
      return ok(group);
    }
    const written = await this.groupIws.setIwsCodes(tx, actorOf(context), group, iwsCodeIds, mode);
    if (written.ok) {
      return written;
    }
    // Entfernen scheitert am Fremdschlüssel, solange ein Schaltschrank der Gruppe den Code nutzt.
    return err(
      written.error.code === "INVALID_REFERENCE" &&
        written.error.constraint === "control_cabinet_iws_code_fk"
        ? { code: "IWS_IN_USE" }
        : fromWrite(written.error),
    );
  }

  async setBuildingGroupIws(
    context: TenantContext,
    id: string,
    version: number,
    iwsCodeIds: ReadonlyArray<string>,
  ): Promise<Result<BuildingGroupRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const group = await this.groupIws.find(tx, id);
      if (!group) {
        return err(NOT_FOUND);
      }
      if (group.version !== version) {
        return err({ code: "VERSION_CONFLICT" });
      }
      return this.linkIws(tx, context, group, iwsCodeIds, "advance-version");
    });
  }

  async listIwsCodes(context: TenantContext): Promise<ReadonlyArray<IwsCodeRow>> {
    return this.transaction(context, (tx) => this.iwsCodes.list(tx));
  }

  async createIwsCode(
    context: TenantContext,
    values: IwsCode,
  ): Promise<Result<IwsCodeRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const created = await this.iwsCodes.create(tx, actorOf(context), values);
      return created.ok ? created : err(fromWrite(created.error));
    });
  }

  async iwsImpact(
    context: TenantContext,
    id: string,
  ): Promise<
    Result<
      { version: number; cabinets: number; controllers: number; objects: number; locked: number },
      StructureError
    >
  > {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.transaction(context, async (tx) => {
      const before = await this.iwsCodes.find(tx, id);
      if (before === undefined) {
        return err(NOT_FOUND);
      }
      const ids = await this.cabinets.idsForIws(tx, context.tenantId, id, "read");
      const statuses = await this.controllers.statesForCabinets(tx, context.tenantId, ids, "read");
      const counts = await this.counts.perCabinet(tx, ids, context.tenantId);
      return ok({
        version: before.version,
        cabinets: ids.length,
        controllers: statuses.length,
        objects: sum(counts.values()).objects,
        locked: statuses.filter(({ status }) => isLocked(status)).length,
      });
    });
  }

  /** Ein geänderter IWS-Code benennt alle abhängigen Objektnamen um und protokolliert das (FA-201, FA-204). */
  async changeIwsCode(
    context: TenantContext,
    id: string,
    version: number,
    values: IwsCode,
  ): Promise<
    Result<{ readonly iwsCode: IwsCodeRow; readonly rename: RenameOutcome }, StructureError>
  > {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const before = await this.iwsCodes.find(tx, id);
      if (before === undefined) {
        return err(NOT_FOUND);
      }
      const changed = await this.iwsCodes.change(tx, actorOf(context), before, version, values);
      if (!changed.ok) {
        return err(fromWrite(changed.error));
      }
      if (before.letter === values.letter && before.number === values.number) {
        return ok({ iwsCode: changed.value, rename: NOTHING_RENAMED });
      }
      const ids = await this.cabinets.idsForIws(tx, context.tenantId, id, "update");
      const statuses = await this.controllers.statesForCabinets(
        tx,
        context.tenantId,
        ids,
        "update",
      );
      if (statuses.some(({ status }) => isLocked(status))) {
        return err({ code: "CONTROLLER_LOCKED" });
      }
      // Die Feldgerätesperre bleibt gemäss ADR 0004 ausgenommen. Die Version
      // jedes umbenannten Objekts steigt und meldet offene Entwürfe als Konflikt.
      const rename = await this.names.renameForIws(tx, actorOf(context), id, { iws: values });
      return rename.ok
        ? ok({ iwsCode: changed.value, rename: rename.value })
        : err(fromWrite(rename.error));
    });
  }

  // ── Schaltschränke (Pflichtenheft 3.3, FA-203, FA-204) ───────────────────

  async listCabinets(
    context: TenantContext,
    buildingGroupId: string,
    projectId: string | undefined,
  ): Promise<Result<ReadonlyArray<CabinetSummary>, StructureError>> {
    return this.write(context, async (tx) => {
      const group = await this.groupIws.find(tx, buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const rows = await this.cabinets.listByGroup(tx, buildingGroupId);
      const visible = await this.visibleCabinets(tx, context, rows, projectId);
      const counts = await this.counts.perCabinet(
        tx,
        visible.map((entry) => entry.row.id),
        context.tenantId,
      );
      return ok(
        visible.map(({ row, canEdit }) => ({
          ...row,
          number: formatCabinetNumber({ buildingGroup: group.number, ...row }),
          counts: countsOf(counts, row.id),
          canEdit,
        })),
      );
    });
  }

  /** Nächste freie Anlagenummer und Schaltschrank-Nr. pro Gebäudegruppe und Anlageart (FA-203). */
  async suggest(
    context: TenantContext,
    buildingGroupId: string,
    plantType: number,
  ): Promise<Result<Suggestions, StructureError>> {
    // Nur wer Struktur anlegen kann (Bauherr, Planer), sieht die belegten Nummern einer Gruppe.
    if (context.member.companyType === "contractor") {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const group = await this.groupIws.find(tx, buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const code = suggestPlantCode(plantType, await this.plants.codesInGroup(tx, group.id));
      if (!code.ok) {
        return err(numberingError(code.error));
      }
      return ok({
        plantCode: code.value,
        cabinetNumber: formatCabinetNumber({
          buildingGroup: group.number,
          firstPlant: code.value,
          suffix: 0,
        }),
      });
    });
  }

  private async checkPlantNumber(
    tx: TenantTx,
    group: BuildingGroupRow,
    code: number,
  ): Promise<Result<undefined, StructureError>> {
    const ranges = (await this.ranges.publishedPlantRanges(tx)) ?? FORMAT_ONLY;
    const valid = validatePlantNumber(group.number, code, ranges);
    return valid.ok ? ok(undefined) : err({ code: "PR-08", reason: valid.error.reason });
  }

  /**
   * Neuer Schaltschrank mit provisorischer Nummer (FA-203). Ein normaler Schrank trägt die Nummer seiner ersten
   * Anlage, die gleich mit angelegt wird; ein Medienschrank 6500 erhält den nächsten Zusatz .01, .02 …
   * Bauherr legt überall an; ein Planer nur in einem eigenen offenen Projekt der Phase 3, das den Schrank aufnimmt.
   */
  async createCabinet(
    context: TenantContext,
    buildingGroupId: string,
    input: {
      readonly kind: "standard" | "media" | "no-schema";
      readonly firstPlant?: number;
      readonly plantType?: number;
      readonly name: string;
      readonly plantName?: string;
      readonly plantRoomNumber?: string | null;
      readonly roomNumber: string | null;
      readonly iwsCodeId: string | null;
      readonly projectId?: string;
    },
  ): Promise<Result<CabinetRow, StructureError>> {
    return this.write(context, async (tx) => {
      const actor = actorOf(context);
      const group = await this.groupIws.find(tx, buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const project =
        input.projectId === undefined ? undefined : await this.projects.find(tx, input.projectId);
      if (input.projectId !== undefined && project === undefined) {
        return err(NOT_FOUND);
      }
      if (project?.status === "closed") {
        return err({ code: "PROJECT_CLOSED" });
      }
      const access =
        project === undefined
          ? []
          : await this.projects.assignmentsForProject(tx, context.userId, project.id);
      if (!canEditMasterData(context.member) && !canEditStructure(context.member, access)) {
        return err(FORBIDDEN);
      }
      let firstPlant: number;
      let suffix = 0;
      switch (input.kind) {
        case "media": {
          const existing = await this.cabinets.listByGroup(tx, group.id);
          const next = suggestMediaCabinetSuffix(
            existing.filter((row) => row.firstPlant === MEDIA_PLANT_CODE).map((row) => row.suffix),
          );
          if (!next.ok) {
            return err(numberingError(next.error));
          }
          firstPlant = MEDIA_PLANT_CODE;
          suffix = next.value;
          break;
        }
        case "no-schema":
          // «xxx 0000 00»: höchstens einer pro Gebäudegruppe (Eindeutigkeit der Schranknummer).
          firstPlant = NO_SCHEMA_CABINET;
          break;
        case "standard": {
          if (input.firstPlant !== undefined) {
            firstPlant = input.firstPlant;
          } else {
            const next = suggestPlantCode(
              input.plantType ?? 0,
              await this.plants.codesForNumbering(tx, group.id),
            );
            if (!next.ok) {
              return err(numberingError(next.error));
            }
            firstPlant = next.value;
          }
          if (firstPlant === MEDIA_PLANT_CODE) {
            return err({ code: "SPECIAL_NUMBER", reason: "media-plant" });
          }
          const valid = await this.checkPlantNumber(tx, group, firstPlant);
          if (!valid.ok) {
            return valid;
          }
          break;
        }
        default:
          return input.kind satisfies never;
      }
      if (input.iwsCodeId !== null) {
        await this.iwsCodes.forAssignment(tx, context.tenantId, input.iwsCodeId);
      }
      const created = await this.cabinets.create(tx, actor, {
        buildingGroupId: group.id,
        firstPlant,
        suffix,
        name: input.name,
        roomNumber: input.roomNumber,
        iwsCodeId: input.iwsCodeId,
        remark: null,
        numberStatus: "provisional",
      });
      if (!created.ok) {
        return err(fromWrite(created.error));
      }
      // Normaler Schrank: erste Anlage mit seiner Nummer; Medienschrank: Anlage 6500 «UV Mieter/Partner».
      if (input.kind !== "no-schema") {
        const plant = await this.plants.create(tx, actor, {
          buildingGroupId: group.id,
          controlCabinetId: created.value.id,
          code: firstPlant,
          name: input.plantName ?? input.name,
          roomNumber: input.plantRoomNumber ?? null,
          remark: null,
          numberStatus: "provisional",
        });
        if (!plant.ok) {
          return err(fromWrite(plant.error));
        }
      }
      if (project !== undefined) {
        const added = await this.projects.addCabinet(tx, actor, project, created.value.id);
        if (!added.ok) {
          return err(fromWrite(added.error));
        }
      }
      return created;
    });
  }

  async cabinet(
    context: TenantContext,
    id: string,
  ): Promise<Result<CabinetDetail, StructureError>> {
    return this.write(context, async (tx) => {
      const access = await this.access(
        tx,
        context,
        await this.cabinets.find(tx, id, context.tenantId),
      );
      if (!access.ok) {
        return access;
      }
      const { cabinet, assignments } = access.value;
      const group = await this.groupIws.find(tx, cabinet.buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const scheme = await this.names.namingScheme(tx, context.tenantId);
      const iwsCode =
        cabinet.iwsCodeId === null ? undefined : await this.iwsCodes.find(tx, cabinet.iwsCodeId);
      const plantRows = await this.plants.listByCabinet(tx, cabinet.id);
      const controllerRows = await this.controllers.listByCabinet(tx, cabinet.id, context.tenantId);
      const controllerIds = controllerRows.map((row) => row.id);
      const [plantCounts, controllerCounts, cabinetCounts, plantIds, mstpRows] = [
        await this.counts.perPlant(
          tx,
          plantRows.map((row) => row.id),
          context.tenantId,
        ),
        await this.counts.perAssignment(tx, controllerIds, context.tenantId),
        await this.counts.perCabinet(tx, [cabinet.id], context.tenantId),
        await this.controllers.plantIds(tx, controllerIds, context.tenantId),
        await this.mstp.listByControllers(tx, controllerIds, context.tenantId),
      ];
      const canEdit = canEditStructure(context.member, assignments);
      const letter = suggestControllerLetter(
        controllerRows.map((row) => row.letter),
        canEdit
          ? await this.controllers.occupiedDeviceLetters(tx, context.tenantId, cabinet)
          : undefined,
      );
      // FA-205, FA-206. Nur den Vorschlag auf Kollision prüfen. Die Daten der
      // belegenden SPS können einem anderen Projekt gehören.
      let controllerSuggestion: CabinetDetail["controllerSuggestion"] = null;
      if (canEdit && letter.ok) {
        const instance =
          iwsCode && suggestDeviceInstance(iwsCode.number, letter.value, group.number);
        controllerSuggestion = {
          letter: letter.value,
          deviceName:
            this.deviceName(scheme, iwsCode, group.number, cabinet.firstPlant, letter.value) ??
            null,
          deviceInstance: instance?.ok ? instance.value : null,
          instanceTaken: instance?.ok
            ? await this.controllers.instanceTaken(tx, instance.value, context.tenantId)
            : false,
        };
      }
      return ok({
        ...cabinet,
        number: formatCabinetNumber({ buildingGroup: group.number, ...cabinet }),
        counts: countsOf(cabinetCounts, cabinet.id),
        hasB5Reference: await this.cabinets.hasB5Reference(tx, cabinet.id, context.tenantId),
        canOpenObjectLists: cabinetRole(context.member, assignments) !== undefined,
        canEdit,
        controllerSuggestion,
        buildingGroup: group,
        iwsCode,
        plants: plantRows.map((row) => ({
          ...row,
          number: plantNumber(group.number, row.code),
          counts: countsOf(plantCounts, row.id),
        })),
        controllers: controllerRows.map((row) => {
          const assigned = plantIds.get(row.id) ?? [];
          const byPlant =
            controllerCounts.byController.get(row.id) ??
            new Map<string, Counts & { direct: Counts }>();
          const deviceName = this.deviceName(
            scheme,
            iwsCode,
            group.number,
            cabinet.firstPlant,
            row.letter,
          );
          return {
            ...row,
            ...controllerPermissions(context.member, assignments, row.status),
            deviceName,
            plantIds: assigned,
            plantCounts: assigned.map((plantId) => ({
              plantId,
              ...countsOf(byPlant, plantId),
              direct: byPlant.get(plantId)?.direct ?? { fieldDevices: 0, objects: 0 },
            })),
            counts: sum(byPlant.values()),
            mstpDevices: mstpRows
              .filter((device) => device.controllerId === row.id)
              .map((device) => ({
                ...withGaDevice(device, row.letter),
                counts: countsOf(controllerCounts.byBus, device.id),
              })),
          };
        }),
      });
    });
  }

  /** Device Name, z. B. `B015_228_1111_CAA` (FA-205); ohne gültige Bausteine `undefined`. */
  private deviceName(
    scheme: NamingScheme,
    iws: IwsCode | undefined,
    group: number,
    firstPlant: number,
    letter: string,
    bus?: Pick<MstpRow, "letter" | "deviceTypeLetter">,
  ): string | undefined {
    const ga = formatGaDevice(letter, bus?.letter, bus?.deviceTypeLetter);
    if (!ga.ok) {
      return undefined;
    }
    const name = buildDeviceName(
      {
        iws: iws ?? { letter: "", number: 0 },
        buildingGroup: group,
        plant: firstPlant,
        gaDevice: ga.value,
      },
      scheme,
    );
    return name.ok ? name.value : undefined;
  }

  /** Name, Raum, IWS-Code und Bemerkung; ein neuer IWS-Code benennt die Objekte des Schranks um. */
  async updateCabinet(
    context: TenantContext,
    id: string,
    version: number,
    values: {
      readonly name: string;
      readonly roomNumber: string | null;
      readonly iwsCodeId: string | null;
      readonly remark: string | null;
    },
  ): Promise<Result<CabinetRow, StructureError>> {
    return this.write(context, async (tx) => {
      // Dieselbe Reihenfolge wie bei der globalen IWS-Korrektur.
      const iws =
        values.iwsCodeId === null
          ? undefined
          : await this.iwsCodes.forAssignment(tx, context.tenantId, values.iwsCodeId);
      const editable = await this.access(
        tx,
        context,
        await this.cabinets.find(tx, id, context.tenantId, "update"),
      );
      if (!editable.ok) {
        return editable;
      }
      const { cabinet: before, assignments } = editable.value;
      if (!canEditStructure(context.member, assignments)) {
        return err(FORBIDDEN);
      }
      if (values.iwsCodeId !== before.iwsCodeId) {
        const statuses = await this.controllers.statesForCabinets(
          tx,
          context.tenantId,
          [id],
          "update",
        );
        const allowed = canEditControllerStructure(context, assignments, statuses);
        if (!allowed.ok) {
          return allowed;
        }
      }
      if (values.iwsCodeId === null && before.iwsCodeId !== null) {
        // Ohne IWS-Code lassen sich gespeicherte Object Names nicht mehr bilden (PR-02).
        const counts = await this.counts.perCabinet(tx, [before.id], context.tenantId);
        if (countsOf(counts, before.id).objects > 0) {
          return err({ code: "IWS_HAS_OBJECTS" });
        }
      }
      const updated = await this.cabinets.update(tx, actorOf(context), before, version, values);
      if (!updated.ok) {
        return err(fromWrite(updated.error));
      }
      if (iws !== undefined && values.iwsCodeId !== before.iwsCodeId) {
        const rename = await this.names.renameForCabinet(tx, actorOf(context), before.id, {
          iws: { letter: iws.letter, number: iws.number },
        });
        if (!rename.ok) {
          return err(fromWrite(rename.error));
        }
      }
      return updated;
    });
  }

  /**
   * Schaltschrank-Nr. ändern (FA-204); bestätigte nur durch den Bauherrn. Medienschränke bleiben 6500. Auf Wunsch
   * erhält die erste Anlage dieselbe neue Nummer (die Oberfläche fragt nach, geklärt am 8.12.2026).
   */
  async renumberCabinet(
    context: TenantContext,
    id: string,
    version: number,
    firstPlant: number,
    withPlant: boolean,
  ): Promise<
    Result<{ readonly cabinet: CabinetRow; readonly rename: RenameOutcome }, StructureError>
  > {
    return this.write(context, async (tx) => {
      const editable = await this.editable(
        tx,
        context,
        await this.cabinets.find(tx, id, context.tenantId),
      );
      if (!editable.ok) {
        return editable;
      }
      const before = editable.value;
      if (!this.numberChangeAllowed(context, before.numberStatus)) {
        return err({ code: "CONFIRMED" });
      }
      if (before.suffix !== 0) {
        return err({ code: "MEDIA_CABINET" });
      }
      if (before.firstPlant === NO_SCHEMA_CABINET) {
        return err({ code: "SPECIAL_NUMBER", reason: "no-schema" });
      }
      if (firstPlant === MEDIA_PLANT_CODE) {
        return err({ code: "SPECIAL_NUMBER", reason: "media-plant" });
      }
      const group = await this.groupIws.find(tx, before.buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const valid = await this.checkPlantNumber(tx, group, firstPlant);
      if (!valid.ok) {
        return valid;
      }
      const owner = await this.plants.findByCode(tx, group.id, firstPlant);
      if (owner !== undefined && owner.controlCabinetId !== before.id) {
        return err({
          code: "PLANT_ELSEWHERE",
          cabinet: await this.cabinetNumberOf(tx, group, owner.controlCabinetId),
        });
      }
      const updated = await this.cabinets.update(tx, actorOf(context), before, version, {
        firstPlant,
      });
      if (!updated.ok) {
        return err(fromWrite(updated.error));
      }
      const first = withPlant
        ? await this.plants.findByCode(tx, group.id, before.firstPlant)
        : undefined;
      if (
        first === undefined ||
        first.controlCabinetId !== before.id ||
        first.code === firstPlant
      ) {
        return ok({ cabinet: updated.value, rename: NOTHING_RENAMED });
      }
      const changed = await this.changePlantCode(
        tx,
        context,
        group,
        first,
        first.version,
        firstPlant,
      );
      return changed.ok ? ok({ cabinet: updated.value, rename: changed.value.rename }) : changed;
    });
  }

  private async cabinetNumberOf(
    tx: TenantTx,
    group: BuildingGroupRow,
    cabinetId: string,
  ): Promise<string> {
    const cabinet = await this.cabinets.find(tx, cabinetId, group.tenantId);
    return cabinet === undefined
      ? ""
      : formatCabinetNumber({ buildingGroup: group.number, ...cabinet });
  }

  /** Anlagenummer ändern samt Objektnamen; Rechte und PR-08 prüfen die Aufrufer gemeinsam mit diesem Schritt. */
  private async changePlantCode(
    tx: TenantTx,
    context: TenantContext,
    group: BuildingGroupRow,
    plant: PlantRow,
    version: number,
    code: number,
  ): Promise<Result<{ readonly plant: PlantRow; readonly rename: RenameOutcome }, StructureError>> {
    if (!this.numberChangeAllowed(context, plant.numberStatus)) {
      return err({ code: "CONFIRMED" });
    }
    // FA-204, FA-708: Gerätespeicherungen halten FOR SHARE auf der SPS. Vor dem
    // Lesen der Objektnamen zuerst Schrank und SPS sperren wie bei einer IWS-Korrektur.
    const cabinet = await this.cabinets.find(
      tx,
      plant.controlCabinetId,
      context.tenantId,
      "update",
    );
    if (!cabinet) {
      return err(NOT_FOUND);
    }
    const fits = checkPlantInCabinet(cabinet.firstPlant, code);
    if (!fits.ok) {
      return err(fits.error);
    }
    const valid = await this.checkPlantNumber(tx, group, code);
    if (!valid.ok) {
      return valid;
    }
    if (plant.code !== code) {
      const states = await this.controllers.statesForCabinets(
        tx,
        context.tenantId,
        [cabinet.id],
        "update",
      );
      const plants = await this.controllers.plantIds(
        tx,
        states.map((row) => row.id),
        context.tenantId,
      );
      const affected = states.filter((row) => plants.get(row.id)?.includes(plant.id));
      const access = await this.access(tx, context, cabinet);
      if (!access.ok) {
        return access;
      }
      const allowed = canEditControllerStructure(context, access.value.assignments, affected);
      if (!allowed.ok) {
        return allowed;
      }
    }
    const updated = await this.plants.update(tx, actorOf(context), plant, version, { code });
    if (!updated.ok) {
      return err(fromWrite(updated.error));
    }
    if (plant.code === code) {
      return ok({ plant: updated.value, rename: NOTHING_RENAMED });
    }
    const rename = await this.names.renameForPlant(tx, actorOf(context), plant.id, { plant: code });
    return rename.ok
      ? ok({ plant: updated.value, rename: rename.value })
      : err(fromWrite(rename.error));
  }

  /** Provisorische Nummer bestätigen, nur Bauherr (FA-204). */
  async confirmCabinet(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<CabinetRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const before = await this.cabinets.find(tx, id, context.tenantId);
      if (before === undefined) {
        return err(NOT_FOUND);
      }
      const updated = await this.cabinets.update(tx, actorOf(context), before, version, {
        numberStatus: "confirmed",
      });
      return updated.ok ? updated : err(fromWrite(updated.error));
    });
  }

  // ── Anlagen und Räume (PR-08, FA-203, FA-204, FA-210) ────────────────────

  async createPlant(
    context: TenantContext,
    cabinetId: string,
    input: {
      readonly code?: number;
      readonly plantType?: number;
      readonly name: string;
      readonly roomNumber: string | null;
      /** Schaltschrank-Nr. übernimmt die Anlage, wenn sie tiefer ist als die erste (FA-204). */
      readonly withCabinet?: boolean;
    },
  ): Promise<Result<PlantRow, StructureError>> {
    return this.write(context, async (tx) => {
      const editable = await this.editable(
        tx,
        context,
        await this.cabinets.find(tx, cabinetId, context.tenantId),
      );
      if (!editable.ok) {
        return editable;
      }
      const cabinet = editable.value;
      const group = await this.groupIws.find(tx, cabinet.buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      let code: number;
      if (input.code === undefined) {
        const next = suggestPlantCode(
          input.plantType ?? 0,
          await this.plants.codesForNumbering(tx, group.id),
        );
        if (!next.ok) {
          return err(numberingError(next.error));
        }
        code = next.value;
      } else {
        code = input.code;
      }
      const fits = checkPlantInCabinet(cabinet.firstPlant, code);
      if (!fits.ok) {
        return err(fits.error);
      }
      const valid = await this.checkPlantNumber(tx, group, code);
      if (!valid.ok) {
        return valid;
      }
      const created = await this.plants.create(tx, actorOf(context), {
        buildingGroupId: group.id,
        controlCabinetId: cabinet.id,
        code,
        name: input.name,
        roomNumber: input.roomNumber,
        remark: null,
        numberStatus: "provisional",
      });
      if (!created.ok) {
        return err(fromWrite(created.error));
      }
      if (input.withCabinet !== true || !lowerThanFirstPlant(cabinet, code)) {
        return created;
      }
      if (!this.numberChangeAllowed(context, cabinet.numberStatus)) {
        return err({ code: "CONFIRMED" });
      }
      const renumbered = await this.cabinets.update(
        tx,
        actorOf(context),
        cabinet,
        cabinet.version,
        {
          firstPlant: code,
        },
      );
      return renumbered.ok ? created : err(fromWrite(renumbered.error));
    });
  }

  private async plantContext(
    tx: TenantTx,
    context: TenantContext,
    plantId: string,
  ): Promise<Result<CabinetAccess & { readonly plant: PlantRow }, StructureError>> {
    const plant = await this.plants.find(tx, plantId);
    if (plant === undefined) {
      return err(NOT_FOUND);
    }
    const access = await this.access(
      tx,
      context,
      await this.cabinets.find(tx, plant.controlCabinetId, context.tenantId),
    );
    if (!access.ok) {
      return access;
    }
    return canEditStructure(context.member, access.value.assignments)
      ? ok({ plant, ...access.value })
      : err(FORBIDDEN);
  }

  async updatePlant(
    context: TenantContext,
    plantId: string,
    version: number,
    values: {
      readonly name?: string;
      readonly roomNumber?: string | null;
      readonly remark: string | null;
    },
  ): Promise<Result<PlantRow, StructureError>> {
    return this.write(context, async (tx) => {
      const found = await this.plantContext(tx, context, plantId);
      if (!found.ok) {
        return found;
      }
      const { plant } = found.value;
      if (plant.version !== version) {
        return err({ code: "VERSION_CONFLICT" });
      }
      if (
        plant.fromPlantDatabase &&
        ((values.name !== undefined && values.name !== plant.name) ||
          (values.roomNumber !== undefined && values.roomNumber !== plant.roomNumber))
      ) {
        return err({ code: "PLANT_DATABASE_LEADING" });
      }
      const updated = await this.plants.update(
        tx,
        actorOf(context),
        plant,
        version,
        plant.fromPlantDatabase ? { remark: values.remark } : values,
      );
      return updated.ok ? updated : err(fromWrite(updated.error));
    });
  }

  /**
   * Anlagenummer ändern; alle Objektnamen der Anlage werden umbenannt und protokolliert (FA-204). Ist es die erste
   * Anlage des Schranks, ändert sich auf Wunsch auch die Schaltschrank-Nr. (die Oberfläche fragt nach).
   */
  async renumberPlant(
    context: TenantContext,
    plantId: string,
    version: number,
    code: number,
    withCabinet: boolean,
  ): Promise<
    Result<
      {
        readonly plant: PlantRow;
        readonly rename: RenameOutcome;
        readonly cabinetRenumbered: boolean;
      },
      StructureError
    >
  > {
    return this.write(context, async (tx): Promise<Result<RenumberedPlant, StructureError>> => {
      const found = await this.plantContext(tx, context, plantId);
      if (!found.ok) {
        return found;
      }
      const { plant, cabinet } = found.value;
      const group = await this.groupIws.find(tx, plant.buildingGroupId);
      if (group === undefined) {
        return err(NOT_FOUND);
      }
      const changed = await this.changePlantCode(tx, context, group, plant, version, code);
      if (!changed.ok) {
        return changed;
      }
      // Die erste Anlage nimmt die Schrank-Nr. mit; eine tiefere Nummer darf sie übernehmen (FA-204, 9.12.2026).
      const follows =
        withCabinet &&
        cabinet.suffix === 0 &&
        plant.code !== code &&
        (cabinet.firstPlant === plant.code || lowerThanFirstPlant(cabinet, code));
      if (!follows) {
        return ok({ ...changed.value, cabinetRenumbered: false });
      }
      if (!this.numberChangeAllowed(context, cabinet.numberStatus)) {
        return err({ code: "CONFIRMED" });
      }
      const renumbered = await this.cabinets.update(
        tx,
        actorOf(context),
        cabinet,
        cabinet.version,
        {
          firstPlant: code,
        },
      );
      return renumbered.ok
        ? ok({ ...changed.value, cabinetRenumbered: true })
        : err(fromWrite(renumbered.error));
    });
  }

  async confirmPlant(
    context: TenantContext,
    plantId: string,
    version: number,
  ): Promise<Result<PlantRow, StructureError>> {
    if (!canEditMasterData(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const plant = await this.plants.find(tx, plantId);
      if (plant === undefined) {
        return err(NOT_FOUND);
      }
      const updated = await this.plants.update(tx, actorOf(context), plant, version, {
        numberStatus: "confirmed",
      });
      return updated.ok ? updated : err(fromWrite(updated.error));
    });
  }

  async listRooms(
    context: TenantContext,
    plantId: string,
  ): Promise<Result<ReadonlyArray<RoomRow & { readonly code: string }>, StructureError>> {
    return this.write(context, async (tx) => {
      const plant = await this.plants.find(tx, plantId);
      if (plant === undefined) {
        return err(NOT_FOUND);
      }
      const access = await this.access(
        tx,
        context,
        await this.cabinets.find(tx, plant.controlCabinetId, context.tenantId),
      );
      if (!access.ok) {
        return access;
      }
      const rows = await this.rooms.listByPlant(tx, plant.id);
      return ok(rows.map((row) => ({ ...row, code: formatRoomCode(row.kind, row.index) })));
    });
  }

  /** Neuer Raum bzw. neue Zone erhält das nächste freie Kürzel, z. B. R03 (FA-210). */
  async createRoom(
    context: TenantContext,
    plantId: string,
    input: { readonly kind: RoomKind; readonly roomNumber: string; readonly name: string },
  ): Promise<Result<RoomRow, StructureError>> {
    return this.write(context, async (tx) => {
      const found = await this.plantContext(tx, context, plantId);
      if (!found.ok) {
        return found;
      }
      const existing = await this.rooms.listByPlant(tx, plantId);
      const index = suggestRoomIndex(
        input.kind,
        existing.filter((row) => row.kind === input.kind).map((row) => row.index),
      );
      if (!index.ok) {
        return err(numberingError(index.error));
      }
      const created = await this.rooms.create(tx, actorOf(context), {
        plantId,
        kind: input.kind,
        index: index.value,
        roomNumber: input.roomNumber,
        name: input.name,
      });
      return created.ok ? created : err(fromWrite(created.error));
    });
  }

  async roomDevices(
    context: TenantContext,
    roomId: string,
  ): Promise<Result<ReadonlyArray<RoomDevice>, StructureError>> {
    return this.write(context, async (tx) => {
      const room = await this.rooms.find(tx, roomId);
      if (!room) {
        return err(NOT_FOUND);
      }
      const access = await this.plantContext(tx, context, room.plantId);
      if (!access.ok) {
        return access;
      }
      const devices = await this.devices.inRoom(
        tx,
        context.tenantId,
        room.plantId,
        formatRoomCode(room.kind, room.index),
      );
      const locks = await this.locks.holdersOf(
        tx,
        devices.map((device) => device.id),
      );
      return ok(
        devices.map((device) => {
          const ga = formatGaDevice(
            device.controllerLetter,
            device.bus ?? undefined,
            device.deviceType ?? undefined,
          );
          const lock = locks.get(device.id);
          const locked = lock !== undefined && lock.userId !== context.userId;
          return {
            id: device.id,
            version: device.version,
            gaDevice: ga.ok ? ga.value : "",
            tag: device.systemPart + device.apparatus + String(device.position).padStart(2, "0"),
            roomNumber: device.roomNumber,
            unverifiedRoomNumber: device.unverifiedRoomNumber,
            mountingLocation: device.mountingLocation,
            textIndividual: device.textIndividual,
            lockedBy: locked ? lock.name : null,
            canEdit:
              !locked &&
              controllerPermissions(context.member, access.value.assignments, device.status)
                .canEditStructure,
          };
        }),
      );
    });
  }

  async updateRoom(
    context: TenantContext,
    roomId: string,
    version: number,
    values: { readonly roomNumber: string; readonly name: string },
    selected: ReadonlyArray<{ readonly id: string; readonly version: number }>,
  ): Promise<Result<RoomRow, StructureError>> {
    return this.write(context, async (tx) => {
      const room = await this.rooms.find(tx, roomId);
      if (room === undefined) {
        return err(NOT_FOUND);
      }
      const found = await this.plantContext(tx, context, room.plantId);
      if (!found.ok) {
        return found;
      }
      const actor = actorOf(context);
      if (selected.length === 0) {
        return this.rooms.update(tx, actor, room, version, values);
      }
      // Gleiche Sperrreihenfolge wie beim Umbenennen. Erst SPS, dann Feldgeräte und Fremdsperren prüfen.
      const { cabinet, assignments } = found.value;
      const states = await this.controllers.statesForCabinets(
        tx,
        context.tenantId,
        [cabinet.id],
        "update",
      );
      const versions = new Map(selected.map((entry) => [entry.id, entry.version]));
      const ids = [...versions.keys()];
      const rows = await this.devices.inRoom(
        tx,
        context.tenantId,
        room.plantId,
        formatRoomCode(room.kind, room.index),
        ids,
      );
      if (rows.length !== selected.length) {
        return err(NOT_FOUND);
      }
      const affected = new Set(rows.map((row) => row.controllerId));
      const targets = states.filter((row) => affected.has(row.id));
      if (targets.length !== affected.size) {
        return err(NOT_FOUND);
      }
      const allowed = canEditControllerStructure(context, assignments, targets);
      if (!allowed.ok) {
        return allowed;
      }
      if (rows.some((row) => row.version !== versions.get(row.id))) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const lock = await this.locks.heldByOther(tx, ids, context.userId);
      if (lock) {
        return err({ code: "LOCKED", name: lock.name });
      }
      // Die Einzeländerungen bleiben im Audit. Ein Ereignis aktualisiert Struktur, Geräte und Prüfungen.
      return withCollapsedEvents(tx, [], async () => {
        const updated = await this.rooms.update(tx, actor, room, version, values);
        if (!updated.ok) {
          return updated;
        }
        await this.devices.setRoomNumber(tx, actor, rows, values.roomNumber);
        await recordChange(tx, {
          ...actor,
          visibility: cabinetVisibility(cabinet.id),
          entity: "field_device",
          operation: "bulk-update",
          scope: { roomId, plantId: room.plantId, controlCabinetId: cabinet.id },
          oldValues: { roomNumber: room.roomNumber },
          newValues: {
            roomNumber: values.roomNumber,
            devices: rows.filter((row) => row.roomNumber !== values.roomNumber).length,
          },
        });
        return updated;
      });
    });
  }

  // ── Controller und MS/TP-Geräte (FA-205 bis FA-209, PR-09, PR-10, PR-21) ─

  private async instanceFor(
    tx: TenantTx,
    cabinet: CabinetRow,
    letter: string,
    requested: number | undefined,
    exceptId?: string,
  ): Promise<Result<number, StructureError>> {
    let value: number;
    if (requested === undefined) {
      if (cabinet.iwsCodeId === null) {
        return err({ code: "IWS_REQUIRED" });
      }
      const iws = await this.iwsCodes.find(tx, cabinet.iwsCodeId);
      const group = await this.groupIws.find(tx, cabinet.buildingGroupId);
      if (iws === undefined || group === undefined) {
        return err(NOT_FOUND);
      }
      const suggested = suggestDeviceInstance(iws.number, letter, group.number);
      if (!suggested.ok) {
        return err({ code: "PR-09", reason: "out-of-range" });
      }
      value = suggested.value;
    } else {
      value = requested;
    }
    if (!isValidDeviceInstance(value)) {
      return err({ code: "PR-09", reason: "out-of-range" });
    }
    if (await this.controllers.instanceTaken(tx, value, cabinet.tenantId, exceptId)) {
      return err({ code: "PR-09", reason: "instance-taken" });
    }
    return ok(value);
  }

  /** Controller mit nächstem Buchstaben und vorgeschlagener Device Instance (FA-205, FA-206). */
  async createController(
    context: TenantContext,
    cabinetId: string,
    input: ControllerInput & {
      readonly plantIds: ReadonlyArray<string>;
      readonly expected?: { readonly letter: string; readonly deviceName: string | null };
    },
  ): Promise<Result<ControllerSaved, StructureError>> {
    return this.write(context, async (tx) => {
      const editable = await this.editable(
        tx,
        context,
        await this.cabinets.find(tx, cabinetId, context.tenantId),
      );
      if (!editable.ok) {
        return editable;
      }
      // FA-205/708 · Den angezeigten Vorschlag bis zum Anlegen schützen. Wie bei der
      // globalen Korrektur zuerst den IWS-Code, danach den Schrank sperren.
      const previous = editable.value;
      const iws =
        previous.iwsCodeId === null
          ? undefined
          : await this.iwsCodes.forAssignment(tx, context.tenantId, previous.iwsCodeId);
      const cabinet = await this.cabinets.find(tx, cabinetId, context.tenantId, "update");
      if (!cabinet || previous.iwsCodeId !== cabinet.iwsCodeId) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const header = normalizeHeader(input);
      if (!header.ok) {
        return header;
      }
      const existing = await this.controllers.listByCabinet(tx, cabinet.id, context.tenantId);
      const letter = suggestControllerLetter(
        existing.map((row) => row.letter),
        await this.controllers.occupiedDeviceLetters(tx, context.tenantId, cabinet),
      );
      if (!letter.ok) {
        return err(numberingError(letter.error));
      }
      if (input.expected !== undefined) {
        const group = await this.groupIws.find(tx, cabinet.buildingGroupId);
        const scheme = await this.names.namingScheme(tx, context.tenantId);
        const deviceName = group
          ? this.deviceName(scheme, iws, group.number, cabinet.firstPlant, letter.value)
          : undefined;
        if (
          input.expected.letter !== letter.value ||
          input.expected.deviceName !== (deviceName ?? null)
        ) {
          return err({ code: "VERSION_CONFLICT" });
        }
      }
      const instance = await this.instanceFor(tx, cabinet, letter.value, input.deviceInstance);
      if (!instance.ok) {
        return instance;
      }
      const created = await this.controllers.create(tx, actorOf(context), {
        ...header.value.header,
        controlCabinetId: cabinet.id,
        letter: letter.value,
        deviceInstance: instance.value,
      });
      if (!created.ok) {
        return err(fromWrite(created.error));
      }
      const linked = await this.controllers.setPlants(
        tx,
        actorOf(context),
        created.value,
        input.plantIds,
        "initial",
        [],
      );
      if (!linked.ok) {
        return err(fromWrite(linked.error));
      }
      return ok({
        controller: created.value,
        gatewayOutsideSubnet: header.value.gatewayOutsideSubnet,
      });
    });
  }

  private async controllerContext(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
    permission: "canEditStructure" | "canEditHeader",
  ): Promise<
    Result<{ readonly controller: ControllerRow; readonly cabinet: CabinetRow }, StructureError>
  > {
    // Änderungen an der SPS mit Statuswechseln und parallelen Speichervorgängen serialisieren.
    const controller = await this.controllers.findLocked(
      tx,
      controllerId,
      context.tenantId,
      "update",
    );
    if (controller === undefined) {
      return err(NOT_FOUND);
    }
    const found = await this.access(
      tx,
      context,
      await this.cabinets.find(tx, controller.controlCabinetId, context.tenantId),
    );
    if (!found.ok) {
      return found;
    }
    if (isLocked(controller.status)) {
      return err({ code: "CONTROLLER_LOCKED" });
    }
    const { cabinet, assignments } = found.value;
    return controllerPermissions(context.member, assignments, controller.status)[permission]
      ? ok({ controller, cabinet })
      : err(FORBIDDEN);
  }

  async updateController(
    context: TenantContext,
    controllerId: string,
    version: number,
    input: ControllerInput & { readonly deviceInstance: number },
  ): Promise<Result<ControllerSaved, StructureError>> {
    return this.write(context, (tx) =>
      this.updateControllerIn(tx, context, controllerId, version, input),
    );
  }

  /** Kopfdaten in einer laufenden Transaktion ändern, z. B. im Abgleich des B5-Imports (ADR 0007). */
  async updateControllerIn(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
    version: number,
    input: ControllerInput & { readonly deviceInstance: number },
  ): Promise<Result<ControllerSaved, StructureError>> {
    const found = await this.controllerContext(tx, context, controllerId, "canEditHeader");
    if (!found.ok) {
      return found;
    }
    const { controller, cabinet } = found.value;
    const header = normalizeHeader(input, controller.vlan);
    if (!header.ok) {
      return header;
    }
    const instance = await this.instanceFor(
      tx,
      cabinet,
      controller.letter,
      input.deviceInstance,
      controller.id,
    );
    if (!instance.ok) {
      return instance;
    }
    const updated = await this.controllers.update(tx, actorOf(context), controller, version, {
      ...header.value.header,
      deviceInstance: instance.value,
    });
    return updated.ok
      ? ok({ controller: updated.value, gatewayOutsideSubnet: header.value.gatewayOutsideSubnet })
      : err(fromWrite(updated.error));
  }

  /** Gesteuerte Anlagen setzen; nur Anlagen des eigenen Schaltschranks (FA-208). */
  async setControllerPlants(
    context: TenantContext,
    controllerId: string,
    version: number,
    plantIds: ReadonlyArray<string>,
  ): Promise<Result<undefined, StructureError>> {
    return this.write(context, async (tx) => {
      const found = await this.controllerContext(tx, context, controllerId, "canEditStructure");
      if (!found.ok) {
        return found;
      }
      if (found.value.controller.version !== version) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const written = await this.controllers.setPlants(
        tx,
        actorOf(context),
        found.value.controller,
        plantIds,
        "update",
        (await this.controllers.plantIds(tx, [controllerId], context.tenantId)).get(controllerId) ??
          [],
      );
      return written.ok ? written : err(fromWrite(written.error));
    });
  }

  /** MS/TP-Gerät mit nächstem 2. Buchstaben ab B, z. B. ABA (FA-209). */
  async createMstp(
    context: TenantContext,
    controllerId: string,
    name: string,
    expectedGaDevice: string | undefined,
  ): Promise<Result<MstpView, StructureError>> {
    return this.write(context, async (tx) => {
      const found = await this.controllerContext(tx, context, controllerId, "canEditStructure");
      if (!found.ok) {
        return found;
      }
      const existing = await this.mstp.listByControllers(tx, [controllerId], context.tenantId);
      // Die SPS bleibt bis zum Einfügen gesperrt. Zwei Vorschauen auf BBA
      // können so nicht unbemerkt zu BBA und BCA werden (FA-209).
      const next = suggestMstpDevice(
        found.value.controller.letter,
        existing.map((row) => row.letter),
      );
      if (!next) {
        return err({ code: "NO_FREE_NUMBER", scope: "MS/TP-Geräte dieser SPS" });
      }
      if (expectedGaDevice !== undefined && expectedGaDevice !== next.gaDevice) {
        return err({ code: "MSTP_PREVIEW_CHANGED" });
      }
      const created = await this.mstp.create(tx, actorOf(context), {
        controllerId,
        letter: next.letter,
        deviceTypeLetter: "A",
        name,
      });
      return created.ok
        ? ok(withGaDevice(created.value, found.value.controller.letter))
        : err(fromWrite(created.error));
    });
  }

  async renameMstp(
    context: TenantContext,
    mstpId: string,
    version: number,
    name: string,
  ): Promise<Result<MstpView, StructureError>> {
    return this.write(context, async (tx) => {
      const device = await this.mstp.find(tx, mstpId);
      if (device === undefined) {
        return err(NOT_FOUND);
      }
      const found = await this.controllerContext(
        tx,
        context,
        device.controllerId,
        "canEditStructure",
      );
      if (!found.ok) {
        return found;
      }
      const renamed = await this.mstp.rename(tx, actorOf(context), device, version, name);
      return renamed.ok
        ? ok(withGaDevice(renamed.value, found.value.controller.letter))
        : err(fromWrite(renamed.error));
    });
  }
}
