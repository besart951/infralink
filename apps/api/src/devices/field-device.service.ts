import { createHash } from "node:crypto";
import type {
  B5Controller,
  B5Device,
  BacnetObject,
  CatalogContent,
  CatalogTemplate,
  ControllerCounters,
  CustomObjectValues,
  Deviation,
  DeviceError,
  EditScope,
  FieldDevice,
  FieldDeviceNameParts,
  FieldDeviceSpecification,
  Finding,
  LockHolder,
  MaterializedDevice,
  NamingScheme,
  ObjectValues,
  OpenPlaceholder,
  PlaceholderValues,
  Responsibility,
  Result,
  Role,
  TemplateUpdatePlan,
} from "@infralink/domain";
import {
  validObjectBmk,
  b2ReferenceLookup,
  blockingFindings,
  isBlockingSeverity,
  cabinetRole,
  canEdit,
  canonicalSystemPart,
  checkControllerHeader,
  checkControllerDevices,
  hasNcAddressConflict,
  countController,
  countPlaceholders,
  designationText,
  deviceDesignationText,
  editScopesOf,
  err,
  findB4Combination,
  formatCabinetNumber,
  buildDeviceName,
  buildFieldDeviceName,
  controllerGaDevice,
  formatGaDevice,
  formatRoomCode,
  isRoomOrZone,
  isInvalidRoomCode,
  materializeDevice,
  objectAddress,
  withTemplateApparatus,
  ok,
  planTemplateUpdate,
  changedValues,
  normalizeCustomTexts,
  normalizeIpv4,
  normalizeObjectValues,
  selectableApparatus,
  selectableSystemParts,
  suggestPosition,
  templateCandidates,
  valuesOf,
  resolveTextIndividual,
  designationName,
  asCatalogTemplate,
  projectTemplateLabel,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository, toCatalogTemplate } from "../catalog/catalog.repository.ts";
import type { CatalogVersionRow } from "../catalog/catalog.repository.ts";
import {
  ProjectTemplateRepository,
  toProjectTemplate,
} from "../project-templates/project-template.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { inTenantResult, inTenantTransaction } from "../db/tenant-transactions.ts";
import type { Actor } from "../structure/actor.ts";
import { BuildingGroupIwsRepository } from "../structure/building-group.repository.ts";
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import type { CabinetRow } from "../structure/cabinet.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import type { ControllerRow } from "../structure/controller.repository.ts";
import { IwsCodeRepository } from "../structure/iws-code.repository.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { PlantRepository, RoomRepository } from "../structure/plant.repository.ts";
import type { PlantRow, RoomRow } from "../structure/plant.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type {
  ImportedStamps,
  DeviceInsertion,
  BacnetObjectRow,
  BulkField,
  FieldDeviceRow,
  FieldDeviceValues,
  ObjectFilter,
} from "./field-device.repository.ts";
import { FieldDeviceRepository, hwPointsOf, toBacnetObject } from "./field-device.repository.ts";

export type FieldDeviceError =
  | { readonly code: "FORBIDDEN"; readonly scope?: EditScope }
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | {
      readonly code: "DUPLICATE";
      readonly constraint: string;
      readonly existingDeviceName?: string;
    }
  | { readonly code: "INVALID_REFERENCE"; readonly constraint: string }
  | { readonly code: "CHECK_FAILED"; readonly constraint: string }
  | { readonly code: "NO_CATALOG" }
  | { readonly code: "PLANT_NOT_CONTROLLED" }
  | { readonly code: "ROOM_MISSING"; readonly room: string }
  | { readonly code: "TEMPLATE_MISMATCH"; readonly pattern: string }
  | { readonly code: "PR-06"; readonly retiring: boolean }
  | { readonly code: "NO_FREE_POSITION" }
  | {
      readonly code: "MATERIALIZE";
      readonly error: DeviceError;
      readonly objectName?: string | undefined;
    }
  | { readonly code: "RULES"; readonly findings: ReadonlyArray<Finding> }
  | { readonly code: "UP_TO_DATE" }
  /** Jemand anderes bearbeitet das Feldgerät gerade (FA-706). */
  | { readonly code: "LOCKED"; readonly holder: LockHolder };

const NOT_FOUND = { code: "NOT_FOUND" } as const;

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function fromWrite(error: WriteError, deviceName?: string): FieldDeviceError {
  // T-06: Der eindeutige Schlüssel enthält genau die Namensbestandteile im selben Controller.
  // Der bereits materialisierte Name reicht auch bei zwei gleichzeitigen Anlegeversuchen.
  if (error.code === "DUPLICATE" && error.constraint === "field_device_name_uq" && deviceName) {
    return { ...error, existingDeviceName: deviceName };
  }
  return error.code === "FA-304" ? { code: "CHECK_FAILED", constraint: "FA-304" } : error;
}

/** Feldgerät als B5-Zeilen (Pflichtenheft 6.4): Texte aus B4, Zustandstext-Referenz aus B2. */
function b5Device(
  row: FieldDeviceRow,
  plantCode: number,
  names: ReadonlyMap<string, string>,
  byDevice: ReadonlyMap<string, ReadonlyArray<BacnetObjectRow>>,
  content: CatalogContent | undefined,
  references: ReturnType<typeof b2ReferenceLookup>,
): B5Device {
  // Die Bezeichnung aus der importierten Datei gilt vor B3 (Pflichtenheft 6.2, T-03).
  const systemPartText =
    row.systemPartText ?? designationName(content?.systemParts ?? [], row.systemPart);
  const apparatusText =
    row.apparatusText ?? designationName(content?.apparatus ?? [], row.apparatus);
  const textIndividual = row.textIndividual ?? "";
  return {
    name: names.get(row.id) ?? row.id,
    systemPart: row.systemPart,
    apparatus: row.apparatus,
    systemPartText,
    apparatusText,
    position: row.position,
    textIndividual,
    responsibility: row.responsibility,
    bmk: row.bmk ?? undefined,
    specification: row.specification,
    changedAt: row.changedAt ?? undefined,
    changedBy: row.changedByCode ?? undefined,
    b4Known:
      content === undefined
        ? undefined
        : findB4Combination(content.combinations, plantCode, row.systemPart, row.apparatus).ok,
    objects: (byDevice.get(row.id) ?? [])
      .toSorted((left, right) =>
        left.objectName < right.objectName ? -1 : left.objectName > right.objectName ? 1 : 0,
      )
      .map((object) => {
        const value = toBacnetObject(object);
        return {
          objectName: value.objectName,
          description: value.description,
          type: value.type,
          address: value.address,
          textIndividual: resolveTextIndividual(textIndividual, value.textIndividual),
          designation: value.designation,
          textFix: value.textFix,
          instanceNumber: value.instanceNumber,
          stateText: value.stateText,
          blankState: value.stateSource?.blank,
          stateTextReference: references(value.stateText, value.stateSource?.reference),
          notificationClass: value.notificationClass,
          bmk: value.bmk,
          gmsVisible: value.gmsVisible,
          responsibility: value.responsibility,
          refObject: value.refObject,
          alarmDefinition: value.alarmDefinition,
          hwPoints: value.hwPoints,
          unit: value.unit,
          remark: value.remark,
          size: value.size,
          changedAt: object.changedAt ?? undefined,
          changedBy: object.changedByCode ?? undefined,
        };
      }),
  };
}

/** B5-Export eines Schaltschranks oder Controllers: Blätter pro GA-Gerät und Katalog für die Beilagen (ADR 0005). */
export type CabinetExport = {
  readonly buildingGroup: number;
  readonly firstPlant: number;
  /** 0, beim Medienschrank 1–99 (Dateiname, Pflichtenheft 6.4). */
  readonly suffix: number;
  readonly sheets: ReadonlyArray<B5Controller>;
  readonly catalog: CatalogContent | undefined;
  readonly catalogVersionId: string | undefined;
};
export type ControllerExport = CabinetExport;

/** Controller mit Rolle des Kontos und Feldgerätenamen (M9). */
export type ControllerAccess = {
  readonly scheme: NamingScheme;
  readonly controller: ControllerRow;
  readonly role: Role;
  readonly deviceNames: ReadonlyMap<string, string>;
  readonly deviceRows: ReadonlyArray<FieldDeviceRow & { readonly plantCode: number }>;
};

/** Stand eines Controllers für Prüfen und Revisionen (Pflichtenheft 2.4, 4.7). */
export type ControllerReview = {
  readonly controller: ControllerRow;
  readonly role: Role;
  readonly findings: ReadonlyArray<Finding>;
  readonly devices: ReadonlyArray<{
    readonly row: FieldDeviceRow & { readonly plantCode: number };
    readonly name: string;
  }>;
  readonly objects: ReadonlyArray<{ readonly row: BacnetObjectRow; readonly deviceName: string }>;
};

/** M9, FA-514: Massenänderungen sperren exklusiv, einzelne Speicherungen gemeinsam. */
const SCOPE_LOCKS = { read: undefined, write: "share", bulk: "update" } as const;
type ScopeLock = keyof typeof SCOPE_LOCKS;

/** Stand der B4-Kombination eines Geräts für die Anzeige (PR-06, PR-07, FA-406). */
export type B4State = "ok" | "retiring" | "pending" | "missing";

/** Werte aus einer B5-Datei beim Import (6.2, ADR 0007). */
export type DeviceImport = {
  readonly systemPartApparatusText: string;
  /** Bezeichnung aus der Datei, wo sie von B3 abweicht; `null` heisst B3 (6.2, T-03). */
  readonly systemPartText: string | null;
  readonly apparatusText: string | null;
  readonly objectValues: Readonly<Record<string, ObjectValues>>;
  readonly responsibility: Responsibility;
  readonly specification: FieldDeviceSpecification;
  readonly stamps: ImportedStamps;
};

/** Eingaben zum Anlegen oder Vorschauen (FA-501 bis FA-503). */
export type CreateInput = {
  readonly plantId: string;
  readonly mstpDeviceId: string | null;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly templatePattern: string;
  /** Variante aus den Projektvorlagen des Projekts (FA-410); leer = Katalogvorlage. */
  readonly projectTemplateId?: string | null;
  readonly position: number | undefined;
  readonly textIndividual: string | null;
  readonly roomNumber: string | null;
  readonly bmk: string | null;
  readonly enabledOptionals: ReadonlyArray<string>;
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
};

/** Gesamter Stand eines Geräts beim Speichern («Alle speichern», FA-554). */
export type SaveInput = {
  readonly version: number;
  readonly position: number;
  readonly textIndividual: string | null;
  readonly roomNumber: string | null;
  readonly bmk: string | null;
  readonly responsibility: Responsibility;
  readonly enabledOptionals: ReadonlyArray<string>;
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
  readonly specification: FieldDeviceSpecification;
  readonly objectValues: Readonly<Record<string, ObjectValues>>;
  readonly customObjects: ReadonlyArray<CustomObjectValues>;
};

/** Kontext eines Controllers: Namensbausteine, Rolle, Katalog. */
type PreparedDevice = {
  readonly scope: ControllerScope;
  readonly catalog: Catalog;
  readonly template: CatalogTemplate;
  readonly plant: PlantRow;
  readonly values: FieldDeviceValues;
  readonly materialized: MaterializedDevice;
  readonly b4: B4State;
};

/** FA-806 · Bindet die Übernahme an die geprüften Namen, Objekte, Werte und deren Vorlage. */
function previewKey({ values, materialized, b4 }: PreparedDevice) {
  return createHash("sha256").update(JSON.stringify({ values, materialized, b4 })).digest("hex");
}

type ControllerScope = {
  readonly controller: ControllerRow;
  readonly cabinet: CabinetRow;
  readonly role: Role;
  readonly buildingGroup: number;
  readonly iws: { readonly letter: string; readonly number: number } | undefined;
  readonly plants: ReadonlyArray<PlantRow>;
  readonly scheme: NamingScheme;
};

export type ImportEntry = {
  readonly controllerId: string;
  readonly input: CreateInput & { readonly position: number };
  readonly importing: DeviceImport;
};
type B4Cache = {
  readonly states: Map<string, B4State>;
  openKeys?: ReadonlySet<string>;
};
function requestKey({
  plantCode,
  systemPart,
  apparatus,
}: {
  readonly plantCode: number;
  readonly systemPart: string;
  readonly apparatus: string;
}) {
  return [plantCode, systemPart, apparatus].join("|");
}

type ImportCache = {
  readonly rooms: Map<string, ReadonlyArray<RoomRow>>;
  readonly templates: Map<string, ReadonlyArray<CatalogTemplate>>;
  readonly combinations: B4Cache;
  readonly scopes: Map<string, ControllerScope>;
  readonly catalogs: Map<string, Catalog>;
};
type Catalog = { readonly version: CatalogVersionRow; readonly content: CatalogContent };

export type DeviceSummary = FieldDeviceRow & {
  readonly plantCode: number;
  readonly name: string;
  readonly objectCount: number;
  readonly deviationCount: number;
  readonly hwObjectCount: number;
  readonly latestTemplateVersion: number | undefined;
  readonly templateLabel: string;
  readonly b4: B4State;
  readonly openPlaceholders: number;
  /** Wer das Gerät gerade bearbeitet (FA-706). */
  readonly lockedBy: LockHolder | undefined;
};

/** Das unveränderte Muster erlaubt eine Vorschau mit noch nicht gespeicherten Platzhaltern. */
type TemplateValues = Partial<BacnetObject> & {
  readonly alarmPattern?: string;
  readonly remarkPattern?: string;
};

export type DeviceDetail = {
  readonly device: FieldDeviceRow & { readonly plantCode: number; readonly name: string };
  readonly objects: ReadonlyArray<BacnetObjectRow>;
  /** Vorlagenwerte der überschriebenen Felder pro Objektadresse (FA-506). */
  readonly templateValues: Readonly<Record<string, TemplateValues>>;
  readonly optionals: ReadonlyArray<{
    readonly address: string;
    readonly textFix: string;
    readonly group: string | undefined;
  }>;
  readonly openPlaceholders: ReadonlyArray<OpenPlaceholder>;
  readonly findings: ReadonlyArray<Finding>;
  readonly update: (TemplateUpdatePlan & { readonly latestVersion: number }) | undefined;
  readonly canEdit: ReadonlyArray<EditScope>;
};

export type Preview = {
  readonly previewKey: string;
  readonly fieldDeviceName: string;
  readonly position: number;
  readonly objects: ReadonlyArray<BacnetObject>;
  readonly openPlaceholders: ReadonlyArray<OpenPlaceholder>;
  readonly optionals: DeviceDetail["optionals"];
  readonly b4: B4State;
};

export type DeviceOptions = {
  readonly catalogVersion: CatalogVersionRow;
  readonly plants: ReadonlyArray<{
    readonly id: string;
    readonly code: number;
    readonly name: string;
  }>;
  readonly systemParts: ReadonlyArray<{ readonly code: string; readonly name: string }>;
  readonly rooms: ReadonlyArray<{
    readonly code: string;
    readonly roomNumber: string;
    readonly name: string;
  }>;
  readonly apparatus: ReadonlyArray<{ readonly code: string; readonly name: string }>;
  readonly templates: ReadonlyArray<CatalogTemplate>;
  /** Varianten aus den Projektvorlagen des offenen Projekts (FA-410). */
  readonly projectTemplates: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly confirmed: boolean;
    readonly template: CatalogTemplate;
  }>;
  readonly position: number | undefined;
  readonly mstpDevices: ReadonlyArray<{ readonly id: string; readonly gaDevice: string }>;
};

/**
 * Feldgeräte und BACnet-Objekte (Pflichtenheft 4.5, 4.6): anlegen aus Vorlage, bearbeiten, duplizieren, löschen,
 * Objektliste, Massenbearbeitung, Vorlagen-Update. Rechte nach Rolle und Controller-Status (Kapitel 2.3) und die
 * Prüfregeln laufen bei jedem Speichern auf dem Server.
 */
@Injectable()
export class FieldDeviceService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly devices: FieldDeviceRepository,
    private readonly controllers: ControllerRepository,
    private readonly mstp: MstpRepository,
    private readonly cabinets: CabinetRepository,
    private readonly groups: BuildingGroupIwsRepository,
    private readonly iwsCodes: IwsCodeRepository,
    private readonly plants: PlantRepository,
    private readonly rooms: RoomRepository,
    private readonly projects: ProjectRepository,
    private readonly catalog: CatalogRepository,
    private readonly requests: B4RequestRepository,
    private readonly names: ObjectNameRepository,
    private readonly locks: LockRepository,
    private readonly projectTemplates: ProjectTemplateRepository,
  ) {}

  /**
   * Vorlage, aus der ein Gerät entstand: die Revision seiner Projektvorlage oder die Katalogvorlage seiner
   * Katalogversion (ADR 0006).
   */
  private async deviceTemplate(
    tx: TenantTx,
    device: Pick<FieldDeviceRow, "projectTemplateId" | "templatePattern" | "templateVersion">,
    catalog: Catalog | undefined,
    /** Bei vielen Geräten, z. B. Massenänderungen: jede Revision nur einmal laden (NFA-102). */
    cache?: Map<string, CatalogTemplate | undefined>,
  ): Promise<CatalogTemplate | undefined> {
    if (device.projectTemplateId === null) {
      return catalog?.content.templates.find((entry) => entry.pattern === device.templatePattern);
    }
    const key = `${device.projectTemplateId}|${device.templateVersion}`;
    if (cache?.has(key) === true) {
      return cache.get(key);
    }
    const template = await this.projectTemplateRevision(
      tx,
      device.projectTemplateId,
      device.templateVersion,
    );
    cache?.set(key, template);
    return template;
  }

  private async projectTemplateRevision(
    tx: TenantTx,
    projectTemplateId: string,
    templateVersion: number,
  ): Promise<CatalogTemplate | undefined> {
    const device = { projectTemplateId, templateVersion };
    const row = await this.projectTemplates.find(tx, device.projectTemplateId);
    const revision = await this.projectTemplates.revision(
      tx,
      device.projectTemplateId,
      device.templateVersion,
    );
    return row === undefined || revision === undefined
      ? undefined
      : asCatalogTemplate({
          ...toProjectTemplate(row),
          revision: device.templateVersion,
          title: revision.title,
          objects: revision.objects,
        });
  }

  /**
   * Projektvorlage als Kandidat beim Anlegen: nur aus dem offenen Projekt des Schranks (FA-412, ADR 0006).
   */
  private async projectTemplateOf(
    tx: TenantTx,
    cabinetId: string,
    id: string,
  ): Promise<ReadonlyArray<CatalogTemplate>> {
    const row = await this.projectTemplates.find(tx, id);
    const project = await this.projects.openProjectOf(tx, cabinetId);
    return row === undefined || row.projectId !== project
      ? []
      : [asCatalogTemplate(toProjectTemplate(row))];
  }

  /** Neuere Vorlage für ein Update: aktuelle Revision der Projektvorlage bzw. neueste Katalogversion (FA-405). */
  private async newerTemplate(
    tx: TenantTx,
    device: Pick<FieldDeviceRow, "projectTemplateId" | "templatePattern" | "templateVersion">,
  ): Promise<
    | { readonly template: CatalogTemplate; readonly catalog: CatalogVersionRow | undefined }
    | undefined
  > {
    if (device.projectTemplateId !== null) {
      const row = await this.projectTemplates.find(tx, device.projectTemplateId);
      return row === undefined || row.revision <= device.templateVersion
        ? undefined
        : { template: asCatalogTemplate(toProjectTemplate(row)), catalog: undefined };
    }
    const latest = await this.catalog.latestPublished(tx);
    const next =
      latest === undefined
        ? undefined
        : await this.catalog.template(tx, latest.id, device.templatePattern);
    return latest === undefined ||
      next === undefined ||
      next.templateVersion <= device.templateVersion
      ? undefined
      : { template: toCatalogTemplate(next), catalog: latest };
  }

  /** Sperre eines anderen Kontos verhindert jeden Schreibzugriff, auch über die API (FA-706, T-13). */
  private async lockedByOther(
    tx: TenantTx,
    context: TenantContext,
    deviceIds: ReadonlyArray<string>,
  ): Promise<Result<undefined, FieldDeviceError>> {
    const held = await this.locks.heldByOther(tx, deviceIds, context.userId);
    return held === undefined
      ? ok(undefined)
      : err({
          code: "LOCKED",
          holder: { userId: held.userId, name: held.name, expiresAt: held.expiresAt },
        });
  }

  private read<T>(context: TenantContext, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return inTenantTransaction(this.database.db, context.tenantId, work);
  }

  private write<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, FieldDeviceError>>,
  ): Promise<Result<T, FieldDeviceError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  // ── Kontext ───────────────────────────────────────────────────────────────

  private async scope(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
    lock: ScopeLock = "read",
  ): Promise<Result<ControllerScope, FieldDeviceError>> {
    const mode = SCOPE_LOCKS[lock];
    const controller =
      mode === undefined
        ? await this.controllers.find(tx, controllerId, context.tenantId)
        : await this.controllers.findLocked(tx, controllerId, context.tenantId, mode);
    const cabinet =
      controller === undefined
        ? undefined
        : await this.cabinets.find(tx, controller.controlCabinetId, context.tenantId);
    if (controller === undefined || cabinet === undefined) {
      return err(NOT_FOUND);
    }
    const assignments =
      (await this.projects.assignmentsFor(tx, context, [cabinet.id])).get(cabinet.id) ?? [];
    const role = cabinetRole(context.member, assignments);
    if (role === undefined) {
      // Wer den Schrank nicht sehen darf, erfährt nicht, dass es ihn gibt.
      return err(NOT_FOUND);
    }
    const group = await this.groups.find(tx, cabinet.buildingGroupId);
    const iws =
      cabinet.iwsCodeId === null ? undefined : await this.iwsCodes.find(tx, cabinet.iwsCodeId);
    const plantIds = new Set(
      (await this.controllers.plantIds(tx, [controller.id], context.tenantId)).get(controller.id) ??
        [],
    );
    const plants = (await this.plants.listByCabinet(tx, cabinet.id)).filter((plant) =>
      plantIds.has(plant.id),
    );
    return ok({
      controller,
      cabinet,
      role,
      buildingGroup: group?.number ?? 0,
      iws: iws === undefined ? undefined : { letter: iws.letter, number: iws.number },
      plants,
      scheme: await this.names.namingScheme(tx, context.tenantId),
    });
  }

  /**
   * Darf das Konto das Feldgerät überhaupt bearbeiten? Nur dann holt es die Sperre (FA-706): wer nur liest,
   * blockiert niemanden (Review M8). Läuft in der Transaktion des Aufrufers.
   */
  async mayEdit(tx: TenantTx, context: TenantContext, fieldDeviceId: string): Promise<boolean> {
    const device = await this.devices.find(tx, fieldDeviceId);
    if (device === undefined) {
      return false;
    }
    const scope = await this.scope(tx, context, device.controllerId);
    return scope.ok && editableScopes(scope.value).length > 0;
  }

  private allowed(scope: ControllerScope, edit: EditScope): boolean {
    return canEdit(scope.role, scope.controller.status, edit);
  }

  /** Katalog für neue Geräte: Version des Projekts, sonst die neueste veröffentlichte (FA-402). */
  private async catalogForCabinet(tx: TenantTx, cabinetId: string): Promise<Catalog | undefined> {
    const bound = await this.projects.boundCatalogOf(tx, cabinetId);
    const version =
      bound === undefined
        ? await this.catalog.latestPublished(tx)
        : await this.catalog.findVersion(tx, bound);
    return version === undefined
      ? undefined
      : { version, content: await this.catalog.content(tx, version.id) };
  }

  private async catalogById(
    tx: TenantTx,
    cache: Map<string, Catalog>,
    id: string,
  ): Promise<Catalog | undefined> {
    const cached = cache.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const version = await this.catalog.findVersion(tx, id);
    if (version === undefined) {
      return undefined;
    }
    const loaded = { version, content: await this.catalog.content(tx, id) };
    cache.set(id, loaded);
    return loaded;
  }

  private async gaDevice(
    tx: TenantTx,
    scope: ControllerScope,
    mstpDeviceId: string | null,
  ): Promise<string> {
    const mstp = mstpDeviceId === null ? undefined : await this.mstp.find(tx, mstpDeviceId);
    const ga = formatGaDevice(scope.controller.letter, mstp?.letter, mstp?.deviceTypeLetter);
    return ga.ok ? ga.value : controllerGaDevice(scope.controller.letter);
  }

  private nameParts(
    scope: ControllerScope,
    gaDevice: string,
    plant: number,
    device: { readonly systemPart: string; readonly apparatus: string; readonly position: number },
  ): FieldDeviceNameParts {
    return {
      // Ohne IWS-Code meldet die Namensbildung PR-02 am Feld «iws».
      iws: scope.iws ?? { letter: "", number: 0 },
      buildingGroup: scope.buildingGroup,
      plant,
      gaDevice,
      systemPart: device.systemPart,
      apparatus: device.apparatus,
      position: device.position,
    };
  }

  /** Nur während eines Lesevorgangs oder Imports wiederverwenden, jeweils pro Katalogstand. */
  private async b4State(
    tx: TenantTx,
    catalog: Catalog,
    plantCode: number,
    { systemPart, apparatus }: Pick<FieldDeviceRow, "systemPart" | "apparatus">,
    cache?: B4Cache,
  ): Promise<B4State> {
    const key = [catalog.version.id, plantCode, systemPart, apparatus].join("|");
    const known = cache?.states.get(key);
    if (known !== undefined) {
      return known;
    }
    const found = findB4Combination(catalog.content.combinations, plantCode, systemPart, apparatus);
    let state: B4State;
    if (found.ok) {
      state = found.value.status === "retiring" ? "retiring" : "ok";
    } else {
      const request = { plantCode, systemPart: canonicalSystemPart(systemPart), apparatus };
      if (cache) {
        cache.openKeys ??= new Set(
          (await this.requests.openKeys(tx, catalog.version.tenantId)).map(requestKey),
        );
        state = cache.openKeys.has(requestKey(request)) ? "pending" : "missing";
      } else {
        state = (await this.requests.openFor(tx, request)) ? "pending" : "missing";
      }
    }
    cache?.states.set(key, state);
    return state;
  }

  // ── Optionen und Vorschau (FA-501 bis FA-503) ────────────────────────────

  /** Stufenweise Auswahl: jede Stufe zeigt nur, was B4 für die vorherige erlaubt (FA-501). */
  async options(
    context: TenantContext,
    controllerId: string,
    selection: {
      readonly plantId: string | undefined;
      readonly systemPart: string | undefined;
      readonly apparatus: string | undefined;
      readonly mstpDeviceId: string | undefined;
    },
  ): Promise<Result<DeviceOptions, FieldDeviceError>> {
    return this.read(context, async (tx) => {
      const scope = await this.scope(tx, context, controllerId);
      if (!scope.ok) {
        return scope;
      }
      const catalog = await this.catalogForCabinet(tx, scope.value.cabinet.id);
      if (catalog === undefined) {
        return err({ code: "NO_CATALOG" });
      }
      const { content } = catalog;
      const plant = scope.value.plants.find((entry) => entry.id === selection.plantId);
      const combinations = content.combinations;
      const parts = new Set(
        plant === undefined ? [] : selectableSystemParts(combinations, plant.code),
      );
      const rooms =
        plant === undefined
          ? []
          : (await this.rooms.listByPlant(tx, plant.id)).map((room) => ({
              code: formatRoomCode(room.kind, room.index),
              roomNumber: room.numberConfirmed ? room.roomNumber : "",
              name: room.numberConfirmed ? room.name : "",
            }));
      const systemPart = selection.systemPart;
      const project = await this.projects.openProjectOf(tx, scope.value.cabinet.id);
      const ownRows =
        project === undefined ? [] : await this.projectTemplates.listByProject(tx, project);
      // Ein neuer Apparat bleibt nur wählbar, solange sein B4-Antrag offen ist oder angenommen wurde (FA-411).
      const usable: Array<(typeof ownRows)[number]> = [];
      const requested = new Set<string>();
      for (const row of ownRows) {
        const request =
          row.b4RequestId === null ? undefined : await this.requests.find(tx, row.b4RequestId);
        if (
          row.baseVersion !== null ||
          request?.status === "open" ||
          request?.status === "approved"
        ) {
          usable.push(row);
          if (
            request?.status === "open" &&
            row.baseVersion === null &&
            request.apparatus === row.apparatus &&
            !isInvalidRoomCode(request.systemPart) &&
            request.plantCode === plant?.code &&
            !findB4Combination(combinations, plant.code, request.systemPart, request.apparatus).ok
          ) {
            parts.add(request.systemPart);
            if (
              systemPart !== undefined &&
              request.systemPart === canonicalSystemPart(systemPart)
            ) {
              requested.add(row.id);
            }
          }
        }
      }
      const ownTemplates = usable.map((row) => ({
        id: row.id,
        label: projectTemplateLabel(row.pattern, row.variant),
        confirmed: row.status === "confirmed" && row.revision === row.confirmedRevision,
        template: asCatalogTemplate(toProjectTemplate(row)),
      }));
      const fitting =
        systemPart === undefined
          ? []
          : ownTemplates.filter(
              (entry) =>
                templateCandidates([entry.template], systemPart, entry.template.apparatus).length >
                0,
            );
      // PR-06 · Ein gewöhnlicher Antrag öffnet keine Katalogvariante.
      // FA-411 erlaubt nur den verknüpften neuen Apparat am beantragten Anlageteil.
      const active = new Set(
        plant && systemPart ? selectableApparatus(combinations, plant.code, systemPart) : [],
      );
      const allowed = fitting.filter(
        (entry) => active.has(entry.template.apparatus) || requested.has(entry.id),
      );
      const apparatusCodes = new Set([
        ...active,
        ...allowed.map((entry) => entry.template.apparatus),
      ]);
      const apparatus =
        selection.apparatus !== undefined && apparatusCodes.has(selection.apparatus)
          ? selection.apparatus
          : undefined;
      const templates =
        systemPart === undefined || apparatus === undefined || !active.has(apparatus)
          ? []
          : templateCandidates(content.templates, systemPart, apparatus);
      const projectTemplates =
        apparatus === undefined
          ? []
          : allowed.filter((entry) => entry.template.apparatus === apparatus);
      const positions =
        plant === undefined || apparatus === undefined
          ? undefined
          : await this.devices.positions(tx, controllerId, plant.id, apparatus);
      const position = positions === undefined ? undefined : suggestPosition(positions);
      const mstpRows = await this.mstp.listByControllers(tx, [controllerId], context.tenantId);
      if (
        selection.mstpDeviceId !== undefined &&
        !mstpRows.some((row) => row.id === selection.mstpDeviceId)
      ) {
        return err(NOT_FOUND);
      }
      return ok({
        catalogVersion: catalog.version,
        plants: scope.value.plants.map((entry) => ({
          id: entry.id,
          code: entry.code,
          name: entry.name,
        })),
        systemParts: [...parts].map((code) => ({ code, name: nameOf(content.systemParts, code) })),
        rooms,
        apparatus: [...apparatusCodes].map((code) => ({
          code,
          name: nameOf(content.apparatus, code),
        })),
        templates,
        projectTemplates,
        position: position?.ok === true ? position.value : undefined,
        mstpDevices: mstpRows.map((row) => ({
          id: row.id,
          gaDevice: `${scope.value.controller.letter}${row.letter}${row.deviceTypeLetter}`,
        })),
      });
    });
  }

  private async prepareCreate(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
    input: CreateInput,
    lock: ScopeLock,
    /** B5-Import: Description-Text und Werte aus der Datei, unbekannte B4-Kombination markiert (6.2). */
    importing?: DeviceImport,
    cache?: ImportCache,
  ): Promise<Result<PreparedDevice, FieldDeviceError>> {
    const cached = cache?.scopes.get(controllerId);
    const scope =
      cached === undefined ? await this.scope(tx, context, controllerId, lock) : ok(cached);
    if (!scope.ok) {
      return scope;
    }
    const plant = scope.value.plants.find((entry) => entry.id === input.plantId);
    if (plant === undefined) {
      return err({ code: "PLANT_NOT_CONTROLLED" });
    }
    const cabinetId = scope.value.cabinet.id;
    const catalog = cache?.catalogs.get(cabinetId) ?? (await this.catalogForCabinet(tx, cabinetId));
    if (catalog === undefined) {
      return err({ code: "NO_CATALOG" });
    }
    cache?.scopes.set(controllerId, scope.value);
    cache?.catalogs.set(cabinetId, catalog);
    const projectTemplateId = input.projectTemplateId ?? null;
    let candidates = catalog.content.templates;
    if (projectTemplateId !== null) {
      const key = cabinetId + "|" + projectTemplateId;
      candidates =
        cache?.templates.get(key) ??
        (await this.projectTemplateOf(tx, cabinetId, projectTemplateId));
      cache?.templates.set(key, candidates);
    }
    const template = templateCandidates(candidates, input.systemPart, input.apparatus).find(
      (entry) => entry.pattern === input.templatePattern,
    );
    if (template === undefined) {
      return err({ code: "TEMPLATE_MISMATCH", pattern: input.templatePattern });
    }
    let roomNumber = input.roomNumber;
    if (isRoomOrZone(input.systemPart)) {
      const rooms = cache?.rooms.get(plant.id) ?? (await this.rooms.listByPlant(tx, plant.id));
      cache?.rooms.set(plant.id, rooms);
      const room = rooms.find(
        (entry) => formatRoomCode(entry.kind, entry.index) === input.systemPart,
      );
      if (room === undefined) {
        return err({ code: "ROOM_MISSING", room: input.systemPart });
      }
      // Die Raum-Nr. gehört zum Feldgerät; ohne Angabe die des Raums (FA-210).
      roomNumber = roomNumber ?? (room.numberConfirmed ? room.roomNumber : null);
    }
    const b4 = await this.b4State(tx, catalog, plant.code, input, cache?.combinations);
    // Neue Geräte nur mit aktiver Kombination oder offenem B4-Antrag (FA-404, FA-406).
    if ((b4 === "missing" || b4 === "retiring") && importing === undefined) {
      return err({ code: "PR-06", retiring: b4 === "retiring" });
    }
    let position = input.position;
    if (position === undefined) {
      const next = suggestPosition(
        await this.devices.positions(tx, controllerId, plant.id, input.apparatus),
      );
      if (!next.ok) {
        return err({ code: "NO_FREE_POSITION" });
      }
      position = next.value;
    }
    // Kein Rückfall auf das SPS-Blatt bei fehlendem oder fremdem Busgerät (FA-209).
    const mstp =
      input.mstpDeviceId === null ? undefined : await this.mstp.find(tx, input.mstpDeviceId);
    if (input.mstpDeviceId !== null && mstp?.controllerId !== controllerId) {
      return err(NOT_FOUND);
    }
    const ga = formatGaDevice(scope.value.controller.letter, mstp?.letter, mstp?.deviceTypeLetter);
    if (!ga.ok) {
      return err(NOT_FOUND);
    }
    const gaDevice = ga.value;
    const materialized = materializeDevice(
      {
        template,
        name: this.nameParts(scope.value, gaDevice, plant.code, { ...input, position }),
        systemPartApparatusText:
          importing?.systemPartApparatusText ??
          designationText(
            catalog.content.systemParts,
            withTemplateApparatus(catalog.content.apparatus, template),
            input.systemPart,
            input.apparatus,
          ),
        textIndividual: input.textIndividual ?? undefined,
        enabledOptionals: new Set(input.enabledOptionals),
        placeholderValues: input.placeholderValues,
        objectValues: importing?.objectValues ?? {},
        customObjects: [],
      },
      scope.value.scheme,
    );
    if (!materialized.ok) {
      return err({ code: "MATERIALIZE", error: materialized.error });
    }
    return ok({
      scope: scope.value,
      catalog,
      template,
      plant,
      b4,
      materialized: materialized.value,
      values: {
        controllerId,
        mstpDeviceId: input.mstpDeviceId,
        plantId: plant.id,
        systemPart: input.systemPart,
        apparatus: input.apparatus,
        position,
        roomNumber,
        textIndividual: input.textIndividual,
        bmk: input.bmk,
        responsibility: importing?.responsibility ?? template.objects[0]?.responsibility ?? "P",
        catalogVersionId: catalog.version.id,
        templatePattern: template.pattern,
        templateVersion: template.version,
        projectTemplateId,
        enabledOptionals: input.enabledOptionals,
        placeholderValues: input.placeholderValues,
        specification: importing?.specification ?? {},
        systemPartText: importing?.systemPartText ?? null,
        apparatusText: importing?.apparatusText ?? null,
      },
    });
  }

  /**
   * Feldgeräte aus einer B5-Datei in der Transaktion des Imports anlegen (6.2, ADR 0007). Rechte und Sperre des
   * Controllers prüft dieselbe Logik wie beim Anlegen von Hand; eine unbekannte B4-Kombination wird markiert
   * übernommen und erscheint in den Prüfregeln (PR-06).
   */
  async importDevices(tx: TenantTx, context: TenantContext, entries: ReadonlyArray<ImportEntry>) {
    // Nach Aufbau der Struktur. Die Sperre bleibt bis zum Transaktionsende bestehen.
    // Nur innerhalb dieses Imports bereits gelesene, unveränderte Grundlagen wiederverwenden.
    const cache: ImportCache = {
      scopes: new Map(),
      catalogs: new Map(),
      rooms: new Map(),
      templates: new Map(),
      combinations: { states: new Map() },
    };
    const plans: Array<Result<DeviceInsertion, FieldDeviceError>> = [];
    for (const entry of entries) {
      const { controllerId, input, importing } = entry;
      const prepared = await this.prepareCreate(
        tx,
        context,
        controllerId,
        input,
        "write",
        importing,
        cache,
      );
      if (!prepared.ok) {
        plans.push(prepared);
        continue;
      }
      const { scope, values, materialized } = prepared.value;
      if (!this.allowed(scope, "structure")) {
        plans.push(err({ code: "FORBIDDEN", scope: "structure" }));
        continue;
      }
      plans.push(ok({ values, objects: materialized.objects, stamps: importing.stamps }));
    }
    const ready = plans.flatMap((plan) => (plan.ok ? [plan.value] : []));
    const outcomes = await this.devices.importBatch(tx, actorOf(context), ready);
    if (outcomes.length !== ready.length) {
      throw new Error("Unvollständige Ergebnisse beim Anlegen der Feldgeräte");
    }
    const assigned = outcomes.values();
    return plans.map((plan): Result<undefined, FieldDeviceError> => {
      if (!plan.ok) {
        return plan;
      }
      const next = assigned.next();
      if (next.done) {
        throw new Error("Ergebnis zum vorbereiteten Feldgerät fehlt");
      }
      return next.value.ok ? next.value : err(fromWrite(next.value.error));
    });
  }

  /**
   * Abgleich eines vorhandenen Feldgeräts mit der B5-Datei (6.2, ADR 0007): gewählte Felder aus der Datei, dazu
   * Objekte, die nur die Datei hat, als eigene Objekte (FA-507). Dieselben Prüfungen wie beim Speichern von Hand:
   * Version seit der Vorschau, Sperre (FA-706), Rechte pro Bereich, Prüfregeln. Läuft in der Transaktion des
   * Imports.
   */
  async importMerge(
    tx: TenantTx,
    context: TenantContext,
    id: string,
    version: number,
    values: Readonly<Record<string, ObjectValues>>,
    added: ReadonlyArray<CustomObjectValues>,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    const loaded = await this.loadDevice(tx, context, id, "write");
    if (!loaded.ok) {
      return loaded;
    }
    const { scope, device, plant, objects, catalog, template } = loaded.value;
    if (device.version !== version) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const base = saveInputOf(device, objects);
    const current = templateValuesOf(objects, device.textIndividual ?? undefined);
    const objectValues: Record<string, ObjectValues> = Object.fromEntries(
      Object.entries(current).map(([address, entry]) => [
        address,
        { ...entry, ...values[address] },
      ]),
    );
    // Ein Objekt nur in der Datei ist eine Option der Vorlage (einschalten) oder ein eigenes Objekt (FA-507).
    const optionals = new Set(
      template.objects
        .filter((object) => object.optional)
        .map((object) => objectAddress(object.type, object.address)),
    );
    const enabledOptionals = new Set(base.enabledOptionals);
    const customs: Array<CustomObjectValues> = [];
    for (const entry of added) {
      const address = objectAddress(entry.type, entry.address);
      if (optionals.has(address)) {
        enabledOptionals.add(address);
        const { type: _type, address: _address, ...rest } = entry;
        objectValues[address] = rest;
      } else {
        customs.push(entry);
      }
    }
    const customObjects = [
      ...base.customObjects.map((entry) => ({
        ...entry,
        ...values[objectAddress(entry.type, entry.address)],
      })),
      ...customs,
    ];
    return this.persist(tx, context, {
      scope,
      device,
      plant,
      objects,
      catalog,
      template,
      input: {
        ...base,
        version,
        enabledOptionals: [...enabledOptionals],
        objectValues,
        customObjects,
      },
    });
  }

  /** Live-Vorschau aller Objekte vor dem Anlegen (FA-503). */
  async preview(
    context: TenantContext,
    controllerId: string,
    input: CreateInput,
  ): Promise<Result<Preview, FieldDeviceError>> {
    return this.read(context, async (tx) => {
      const prepared = await this.prepareCreate(tx, context, controllerId, input, "read");
      if (!prepared.ok) {
        return prepared;
      }
      const { materialized, template, values, b4 } = prepared.value;
      return ok({
        previewKey: previewKey(prepared.value),
        fieldDeviceName: materialized.fieldDeviceName,
        position: values.position,
        objects: materialized.objects,
        openPlaceholders: materialized.openPlaceholders,
        optionals: optionalsOf(template),
        b4,
      });
    });
  }

  /** Feldgerät anlegen, Objekte materialisieren, Prüfregeln (FA-501, NFA-103). */
  async create(
    context: TenantContext,
    controllerId: string,
    input: CreateInput,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      const prepared = await this.prepareCreate(tx, context, controllerId, input, "write");
      if (!prepared.ok) {
        return prepared;
      }
      return this.persistDevice(tx, context, input, prepared.value);
    });
  }

  /** FA-806 · Transaktion und Sperre des Plans liegen beim Aufrufer. */
  async createFromPlan(
    tx: TenantTx,
    context: TenantContext,
    projectId: string,
    controllerId: string,
    input: CreateInput,
    expected: string,
  ): Promise<
    Result<FieldDeviceRow, FieldDeviceError | { code: "NOT_RELEASED" } | { code: "STALE_PREVIEW" }>
  > {
    if (input.projectTemplateId) {
      const variant = await this.projectTemplates.planRelease(
        tx,
        projectId,
        input.projectTemplateId,
      );
      if (
        !variant ||
        variant.status !== "confirmed" ||
        variant.confirmedRevision !== variant.revision
      ) {
        return err({ code: "NOT_RELEASED" });
      }
    }
    const prepared = await this.prepareCreate(tx, context, controllerId, input, "write");
    if (!prepared.ok) {
      return prepared;
    }
    if (prepared.value.b4 !== "ok" || prepared.value.catalog.version.status !== "published") {
      return err({ code: "NOT_RELEASED" });
    }
    if (previewKey(prepared.value) !== expected) {
      return err({ code: "STALE_PREVIEW" });
    }
    return this.persistDevice(tx, context, input, prepared.value);
  }

  private async persistDevice(
    tx: TenantTx,
    context: TenantContext,
    input: CreateInput,
    prepared: PreparedDevice,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    const { scope, values, materialized } = prepared;
    if (!this.allowed(scope, "structure")) {
      return err({ code: "FORBIDDEN", scope: "structure" });
    }
    // Platzhalterwerte und BMK sind Ausführungsdaten (Pflichtenheft 2.3), auch beim Anlegen.
    const executionData =
      Object.keys(input.placeholderValues).length > 0 || (input.bmk ?? "") !== "";
    if (executionData && !this.allowed(scope, "execution-data")) {
      return err({ code: "FORBIDDEN", scope: "execution-data" });
    }
    const created = await this.devices.create(tx, actorOf(context), values, materialized.objects);
    if (!created.ok) {
      return err(fromWrite(created.error, materialized.fieldDeviceName));
    }
    const checked = await this.checkSaved(tx, scope, created.value.id);
    return checked.ok ? ok(created.value) : checked;
  }

  // ── Liste und Detail ──────────────────────────────────────────────────────

  /** Feldgeräte eines Controllers mit Zählern und Zuständen (FA-551 bis FA-553, PR-07, PR-19). */
  async list(
    context: TenantContext,
    controllerId: string,
    mstpDeviceId?: string | null,
  ): Promise<
    Result<
      {
        readonly devices: ReadonlyArray<DeviceSummary>;
        readonly counters: ControllerCounters;
        readonly canEdit: ReadonlyArray<EditScope>;
      },
      FieldDeviceError
    >
  > {
    return this.read(context, async (tx) => {
      const scope = await this.scope(tx, context, controllerId);
      if (!scope.ok) {
        return scope;
      }
      const rows = await this.devices.listByController(tx, scope.value.controller, mstpDeviceId);
      const holders = await this.locks.holdersOf(
        tx,
        rows.map((row) => row.id),
      );
      const objects = await this.devices.counterRows(tx, scope.value.controller, mstpDeviceId);
      const byDevice = new Map<string, typeof objects>();
      for (const object of objects) {
        const list = byDevice.get(object.fieldDeviceId);
        if (list === undefined) {
          byDevice.set(object.fieldDeviceId, [object]);
        } else {
          list.push(object);
        }
      }
      const latest = await this.catalog.latestPublished(tx);
      const latestContent =
        latest === undefined ? undefined : await this.catalog.content(tx, latest.id);
      const latestVersions = new Map(
        (latestContent?.templates ?? []).map((template) => [template.pattern, template.version]),
      );
      // Geräte aus Projektvorlagen vergleichen mit deren aktueller Revision (ADR 0006).
      const projectTemplates = await this.projectTemplates.findMany(
        tx,
        rows.flatMap((row) => (row.projectTemplateId === null ? [] : [row.projectTemplateId])),
      );
      const cache = new Map<string, Catalog>();
      const gaCache = new Map<string | null, string>();
      // Viele Geräte teilen Anlage, Anlageteil und Apparat: B4-Status nur einmal pro Kombination bestimmen.
      const b4Cache: B4Cache = { states: new Map() };
      const published: Catalog | undefined =
        latest && latestContent ? { version: latest, content: latestContent } : undefined;
      const devices: Array<DeviceSummary> = [];
      for (const row of rows) {
        const own = byDevice.get(row.id) ?? [];
        const catalog = published ?? (await this.catalogById(tx, cache, row.catalogVersionId));
        const ga =
          gaCache.get(row.mstpDeviceId) ?? (await this.gaDevice(tx, scope.value, row.mstpDeviceId));
        gaCache.set(row.mstpDeviceId, ga);
        devices.push({
          ...row,
          lockedBy: holders.get(row.id),
          name: deviceName(scope.value, ga, row),
          objectCount: own.reduce((sum, row) => sum + row.objectCount, 0),
          deviationCount: own.reduce((sum, row) => sum + row.deviating, 0),
          hwObjectCount: own.reduce((sum, row) => sum + row.hardware, 0),
          templateLabel: labelOf(row, projectTemplates),
          latestTemplateVersion:
            row.projectTemplateId === null
              ? latestVersions.get(row.templatePattern)
              : projectTemplates.get(row.projectTemplateId)?.revision,
          b4: catalog ? await this.b4State(tx, catalog, row.plantCode, row, b4Cache) : "missing",
          openPlaceholders: own.reduce(
            (sum, object) => sum + countOpen(object.alarmDefinition) + countOpen(object.remark),
            0,
          ),
        });
      }
      return ok({
        devices,
        counters: countController(
          objects.map((row) => ({
            type: row.type,
            objectCount: row.objectCount,
            hwPoints: hwPointsOf(row),
          })),
        ),
        canEdit: editableScopes(scope.value),
      });
    });
  }

  private async loadDevice(
    tx: TenantTx,
    context: TenantContext,
    id: string,
    lock: ScopeLock,
  ): Promise<
    Result<
      {
        readonly scope: ControllerScope;
        readonly device: FieldDeviceRow;
        readonly plant: PlantRow;
        readonly objects: ReadonlyArray<BacnetObjectRow>;
        readonly catalog: Catalog;
        readonly template: CatalogTemplate;
      },
      FieldDeviceError
    >
  > {
    const device = await this.devices.find(tx, id);
    if (device === undefined) {
      return err(NOT_FOUND);
    }
    const scope = await this.scope(tx, context, device.controllerId, lock);
    if (!scope.ok) {
      return scope;
    }
    const plant = await this.plants.find(tx, device.plantId);
    const catalog = await this.catalogById(tx, new Map(), device.catalogVersionId);
    const template = await this.deviceTemplate(tx, device, catalog);
    if (plant === undefined || catalog === undefined || template === undefined) {
      return err(NOT_FOUND);
    }
    return ok({
      scope: scope.value,
      device,
      plant,
      objects: await this.devices.objects(tx, id),
      catalog,
      template,
    });
  }

  async detail(
    context: TenantContext,
    id: string,
  ): Promise<Result<DeviceDetail, FieldDeviceError>> {
    return this.read(context, async (tx) => {
      const loaded = await this.loadDevice(tx, context, id, "read");
      if (!loaded.ok) {
        return loaded;
      }
      const { scope, device, plant, objects, catalog, template } = loaded.value;
      const ga = await this.gaDevice(tx, scope, device.mstpDeviceId);
      const base = materializeDevice(
        {
          template,
          name: this.nameParts(scope, ga, plant.code, device),
          systemPartApparatusText: deviceDesignationText(
            catalog.content.systemParts,
            catalog.content.apparatus,
            device,
            template,
          ),
          textIndividual: device.textIndividual ?? undefined,
          enabledOptionals: new Set(device.enabledOptionals),
          placeholderValues: device.placeholderValues,
          objectValues: {},
          customObjects: [],
        },
        scope.scheme,
      );
      const templateValues: Record<string, TemplateValues> = {};
      if (base.ok) {
        const byAddress = new Map(
          base.value.objects.map((object) => [objectAddress(object.type, object.address), object]),
        );
        for (const object of objects) {
          const address = objectAddress(object.type, object.address);
          const original = byAddress.get(address);
          if (original !== undefined && object.overrides.length > 0) {
            templateValues[address] = Object.fromEntries(
              object.overrides.map((field) => [field, original[field]]),
            );
          }
        }
      }
      for (const entry of template.objects) {
        const address = objectAddress(entry.type, entry.address);
        if (entry.remark !== undefined) {
          templateValues[address] = { ...templateValues[address], remarkPattern: entry.remark };
        }
        if (entry.alarmDefinition?.includes("???")) {
          templateValues[address] = {
            ...templateValues[address],
            alarmPattern: entry.alarmDefinition,
          };
        }
      }
      const findings = await this.findingsFor(tx, scope, device.id);
      const newer = await this.newerTemplate(tx, device);
      const update =
        newer === undefined
          ? undefined
          : {
              ...planTemplateUpdate(template, newer.template, deviationsOf(objects)),
              latestVersion: newer.template.version,
            };
      const opened = objects.flatMap((object) => {
        const address = objectAddress(object.type, object.address);
        return (["alarmDefinition", "remark"] as const).flatMap((field) => {
          const text = object[field];
          const open = countOpen(text);
          return text === null || open === 0 ? [] : [{ address, field, open, text }];
        });
      });
      return ok({
        device: {
          ...device,
          plantCode: plant.code,
          name: deviceName(scope, ga, { ...device, plantCode: plant.code }),
        },
        objects,
        templateValues,
        optionals: optionalsOf(template),
        openPlaceholders: opened,
        findings,
        update,
        canEdit: editableScopes(scope),
      });
    });
  }

  // ── Speichern, Duplizieren, Löschen ───────────────────────────────────────

  async save(
    context: TenantContext,
    id: string,
    input: SaveInput,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      const loaded = await this.loadDevice(tx, context, id, "write");
      if (!loaded.ok) {
        return loaded;
      }
      const { scope, device, plant, objects, catalog, template } = loaded.value;
      return this.persist(tx, context, {
        scope,
        device,
        plant,
        objects,
        catalog,
        template,
        input,
      });
    });
  }

  private async persist(
    tx: TenantTx,
    context: TenantContext,
    state: {
      readonly scope: ControllerScope;
      readonly device: FieldDeviceRow;
      readonly plant: PlantRow;
      readonly objects: ReadonlyArray<BacnetObjectRow>;
      readonly catalog: Catalog;
      readonly template: CatalogTemplate;
      readonly input: SaveInput;
      readonly templateVersion?: number;
    },
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    const { scope, device, plant, objects, catalog, template, input } = state;
    const unlocked = await this.lockedByOther(tx, context, [device.id]);
    if (!unlocked.ok) {
      return unlocked;
    }
    const ga = await this.gaDevice(tx, scope, device.mstpDeviceId);
    const storedObjects = objects.map((object) => ({
      ...toBacnetObject(object),
      overrides: object.overrides,
    }));
    const materialized = materializeDevice(
      {
        template,
        name: this.nameParts(scope, ga, plant.code, { ...device, position: input.position }),
        systemPartApparatusText: deviceDesignationText(
          catalog.content.systemParts,
          catalog.content.apparatus,
          device,
          template,
        ),
        textIndividual: input.textIndividual ?? undefined,
        enabledOptionals: new Set(input.enabledOptionals),
        placeholderValues: input.placeholderValues,
        objectValues: Object.fromEntries(
          normalizeObjectValues(
            input.objectValues,
            storedObjects,
            device.textIndividual ?? undefined,
          ),
        ),
        customObjects: normalizeCustomTexts(input.customObjects, storedObjects),
      },
      scope.scheme,
    );
    if (!materialized.ok) {
      const address = materialized.error.address;
      const failed = storedObjects.find((obj) => objectAddress(obj.type, obj.address) === address);
      return err({
        code: "MATERIALIZE",
        error: materialized.error,
        objectName: failed?.objectName,
      });
    }
    // Wer hier nichts bearbeiten darf, speichert auch keinen unveränderten Stand (Version, Ereignis, Protokoll).
    if (editableScopes(scope).length === 0) {
      return err({ code: "FORBIDDEN", scope: "structure" });
    }
    const before = stateOf(device);
    const after = {
      ...before,
      position: input.position,
      roomNumber: input.roomNumber ?? undefined,
      textIndividual: input.textIndividual ?? undefined,
      responsibility: input.responsibility,
      enabledOptionals: input.enabledOptionals,
      bmk: input.bmk ?? undefined,
      placeholderValues: input.placeholderValues,
      specification: { ...input.specification },
    };
    const scopes = editScopesOf(before, after, storedObjects, materialized.value.objects);
    for (const needed of scopes) {
      if (!this.allowed(scope, needed)) {
        return err({ code: "FORBIDDEN", scope: needed });
      }
    }
    // FA-510: Bestehende Importwerte unverändert erhalten, neue Kennzeichen nur mit HW-Punkten.
    const previousByAddress = new Map(
      storedObjects.map((obj) => [objectAddress(obj.type, obj.address), obj]),
    );
    if (
      materialized.value.objects.some(
        (obj) => !validObjectBmk(obj, previousByAddress.get(objectAddress(obj.type, obj.address))),
      )
    ) {
      return err({ code: "CHECK_FAILED", constraint: "object_bmk_requires_hw" });
    }
    const saved = await this.devices.update(
      tx,
      actorOf(context),
      device,
      input.version,
      {
        controllerId: device.controllerId,
        mstpDeviceId: device.mstpDeviceId,
        plantId: device.plantId,
        systemPart: device.systemPart,
        apparatus: device.apparatus,
        position: input.position,
        roomNumber: input.roomNumber,
        textIndividual: input.textIndividual,
        bmk: input.bmk,
        responsibility: input.responsibility,
        catalogVersionId: catalog.version.id,
        templatePattern: template.pattern,
        templateVersion: state.templateVersion ?? device.templateVersion,
        projectTemplateId: device.projectTemplateId,
        enabledOptionals: input.enabledOptionals,
        placeholderValues: input.placeholderValues,
        specification: input.specification,
      },
      materialized.value.objects,
    );
    if (!saved.ok) {
      return err(fromWrite(saved.error, materialized.value.fieldDeviceName));
    }
    const checked = await this.checkSaved(tx, scope, device.id);
    return checked.ok ? ok(saved.value) : checked;
  }

  /** Duplikat mit nächster Position und allen Abweichungen (FA-512). */
  async duplicate(
    context: TenantContext,
    id: string,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      const loaded = await this.loadDevice(tx, context, id, "write");
      if (!loaded.ok) {
        return loaded;
      }
      const { scope, device, plant, objects, catalog, template } = loaded.value;
      if (!this.allowed(scope, "structure")) {
        return err({ code: "FORBIDDEN", scope: "structure" });
      }
      const next = suggestPosition(
        await this.devices.positions(tx, device.controllerId, device.plantId, device.apparatus),
      );
      if (!next.ok) {
        return err({ code: "NO_FREE_POSITION" });
      }
      const ga = await this.gaDevice(tx, scope, device.mstpDeviceId);
      const textIndividual = device.textIndividual ?? undefined;
      const materialized = materializeDevice(
        {
          template,
          name: this.nameParts(scope, ga, plant.code, { ...device, position: next.value }),
          systemPartApparatusText: deviceDesignationText(
            catalog.content.systemParts,
            catalog.content.apparatus,
            device,
            template,
          ),
          textIndividual,
          enabledOptionals: new Set(device.enabledOptionals),
          placeholderValues: device.placeholderValues,
          // Instanznummern und BMK gehören zum einzelnen Gerät in der Ausführung (Phase 5), nicht zur Kopie.
          objectValues: Object.fromEntries(
            Object.entries(templateValuesOf(objects, textIndividual)).map(([address, values]) => [
              address,
              { ...values, instanceNumber: null, bmk: null },
            ]),
          ),
          customObjects: customValuesOf(objects, textIndividual).map((values) => ({
            ...values,
            instanceNumber: null,
            bmk: null,
          })),
        },
        scope.scheme,
      );
      if (!materialized.ok) {
        return err({ code: "MATERIALIZE", error: materialized.error });
      }
      const created = await this.devices.create(
        tx,
        actorOf(context),
        {
          ...valuesOfDevice(device),
          position: next.value,
          // Spezifikation und BMK gehören zum einzelnen Gerät und werden nicht kopiert.
          specification: {},
          bmk: null,
        },
        materialized.value.objects,
      );
      if (!created.ok) {
        return err(fromWrite(created.error, materialized.value.fieldDeviceName));
      }
      const checked = await this.checkSaved(tx, scope, created.value.id);
      return checked.ok ? ok(created.value) : checked;
    });
  }

  /** Löschen nur im bearbeitbaren Status, protokolliert (FA-513). */
  async remove(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<undefined, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      const device = await this.devices.find(tx, id);
      if (device === undefined) {
        return err(NOT_FOUND);
      }
      const scope = await this.scope(tx, context, device.controllerId, "write");
      if (!scope.ok) {
        return scope;
      }
      if (!this.allowed(scope.value, "structure")) {
        return err({ code: "FORBIDDEN", scope: "structure" });
      }
      const unlocked = await this.lockedByOther(tx, context, [id]);
      if (!unlocked.ok) {
        return unlocked;
      }
      const objects = await this.devices.objects(tx, id);
      const removed = await this.devices.delete(
        tx,
        actorOf(context),
        device,
        version,
        objects.map((object) => ({ id: object.id, objectName: object.objectName })),
      );
      return removed.ok ? removed : err(fromWrite(removed.error));
    });
  }

  /** Neue Vorlagenversion bewusst übernehmen; Überschreibungen bleiben (FA-405, PR-19). */
  async applyTemplateUpdate(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<FieldDeviceRow, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      const loaded = await this.loadDevice(tx, context, id, "write");
      if (!loaded.ok) {
        return loaded;
      }
      const { scope, device, plant, objects, template: previous } = loaded.value;
      const newer = await this.newerTemplate(tx, device);
      if (newer === undefined) {
        return err({ code: "UP_TO_DATE" });
      }
      if (!this.allowed(scope, "structure")) {
        return err({ code: "FORBIDDEN", scope: "structure" });
      }
      // Projektvorlagen bleiben in der Katalogversion des Geräts; Katalogvorlagen wechseln auf die neueste.
      const catalog =
        newer.catalog === undefined
          ? loaded.value.catalog
          : { version: newer.catalog, content: await this.catalog.content(tx, newer.catalog.id) };
      const textIndividual = device.textIndividual ?? undefined;
      // Alles mitnehmen, was am Gerät vom alten Vorlagenwert abweicht; der Rest kommt aus der neuen Vorlage.
      const ga = await this.gaDevice(tx, scope, device.mstpDeviceId);
      const base = materializeDevice(
        {
          template: previous,
          name: this.nameParts(scope, ga, plant.code, device),
          systemPartApparatusText: deviceDesignationText(
            loaded.value.catalog.content.systemParts,
            loaded.value.catalog.content.apparatus,
            device,
            previous,
          ),
          textIndividual,
          enabledOptionals: new Set(device.enabledOptionals),
          placeholderValues: device.placeholderValues,
          objectValues: {},
          customObjects: [],
        },
        scope.scheme,
      );
      if (!base.ok) {
        return err({ code: "MATERIALIZE", error: base.error });
      }
      const previousObjects = new Map(
        base.value.objects.map((object) => [objectAddress(object.type, object.address), object]),
      );
      const objectValues = Object.fromEntries(
        objects.flatMap((object) => {
          const address = objectAddress(object.type, object.address);
          const original = previousObjects.get(address);
          return object.origin === "template" && original !== undefined
            ? [[address, changedValues(toBacnetObject(object), original, textIndividual)] as const]
            : [];
        }),
      );
      return this.persist(tx, context, {
        scope,
        device,
        plant,
        objects,
        catalog,
        template: newer.template,
        templateVersion: newer.template.version,
        input: {
          ...saveInputOf(device, objects),
          version,
          objectValues,
        },
      });
    });
  }

  // ── Objektliste und Massenbearbeitung (FA-552 bis FA-554, FA-514) ─────────

  async objects(
    context: TenantContext,
    controllerId: string,
    filter: ObjectFilter & { readonly errors: boolean },
    page: { readonly offset: number; readonly limit: number },
  ): Promise<
    Result<
      { readonly total: number; readonly rows: ReadonlyArray<BacnetObjectRow> },
      FieldDeviceError
    >
  > {
    return this.read(context, async (tx) => {
      const scope = await this.scope(tx, context, controllerId);
      if (!scope.ok) {
        return scope;
      }
      if (!filter.errors) {
        return ok(await this.devices.objectPage(tx, scope.value.controller, filter, page));
      }
      const report = await this.controllerFindings(tx, scope.value, { candidates: filter });
      // Ein Gerätefehler betrifft alle zugehörigen Objekte. Kopfmeldungen bleiben im Prüfbericht.
      const objectNames = new Set<string>();
      const deviceNames = new Set<string>();
      for (const { severity, target } of report.findings) {
        if (!isBlockingSeverity(severity)) {
          continue;
        }
        if (target.objectName !== undefined) {
          objectNames.add(target.objectName);
        } else if (target.fieldDevice !== undefined) {
          deviceNames.add(target.fieldDevice);
        }
      }
      // Die Abfrage ist bereits nach Object Name sortiert. Nur die Treffer selbst ausgeben,
      // auch wenn die Prüfung weitere Objekte des Geräts benötigte.
      const selected = report.objects.filter(
        (row) =>
          (report.matches === undefined || report.matches.has(row.id)) &&
          (objectNames.has(row.objectName) ||
            deviceNames.has(report.names.get(row.fieldDeviceId) ?? "")),
      );
      return ok({
        total: selected.length,
        rows: selected.slice(page.offset, page.offset + page.limit),
      });
    });
  }

  async bulk(
    context: TenantContext,
    controllerId: string,
    selection: ReadonlyArray<{ readonly id: string; readonly version: number }>,
    change: BulkField,
  ): Promise<Result<{ readonly updated: number }, FieldDeviceError>> {
    return this.write(context, async (tx) => {
      // Während Prüfung und Änderung keine parallelen Gerätespeicherungen (FA-514).
      const scope = await this.scope(tx, context, controllerId, "bulk");
      if (!scope.ok) {
        return scope;
      }
      const expected = new Map(selection.map((row) => [row.id, row.version]));
      const rows = await this.devices.objectsByIds(tx, controllerId, [...expected.keys()]);
      if (rows.length === 0) {
        const objectScopes: ReadonlyArray<EditScope> = ["p-object", "u-object", "execution-data"];
        return objectScopes.some((edit) => this.allowed(scope.value, edit))
          ? err({ code: "VERSION_CONFLICT" })
          : err({ code: "FORBIDDEN", scope: "p-object" });
      }
      // PR-14 wie beim Speichern: Zustandstext aus B2, Meldeklasse aus B3.
      const catalog = await this.catalogForCabinet(tx, scope.value.cabinet.id);
      const invalid = catalog === undefined ? undefined : bulkFinding(change, catalog.content);
      if (invalid !== undefined) {
        return err({ code: "RULES", findings: [invalid] });
      }
      const needed = new Set<EditScope>(
        rows.map((row) =>
          change.field === "bmk" || change.field === "remark"
            ? "execution-data"
            : row.responsibility === "U"
              ? "u-object"
              : "p-object",
        ),
      );
      if (change.field === "responsibility") {
        needed.add(change.value === "U" ? "u-object" : "p-object");
      }
      for (const edit of needed) {
        if (!this.allowed(scope.value, edit)) {
          return err({ code: "FORBIDDEN", scope: edit });
        }
      }
      const unlocked = await this.lockedByOther(tx, context, [
        ...new Set(rows.map((row) => row.fieldDeviceId)),
      ]);
      if (!unlocked.ok) {
        return unlocked;
      }
      if (
        rows.length !== selection.length ||
        rows.some((row) => expected.get(row.id) !== row.version)
      ) {
        return err({ code: "VERSION_CONFLICT" });
      }
      if (
        change.field === "bmk" &&
        rows.some((row) => {
          const previous = toBacnetObject(row);
          return !validObjectBmk({ hwPoints: previous.hwPoints, bmk: change.value }, previous);
        })
      ) {
        return err({ code: "CHECK_FAILED", constraint: "object_bmk_requires_hw" });
      }
      if (
        change.field === "notificationClass" &&
        rows.some((row) => hasNcAddressConflict(row, change.value))
      ) {
        return err({
          code: "RULES",
          findings: [
            {
              rule: "PR-14",
              severity: "blocks-save",
              message: "Die Meldeklasse eines NC-Objekts muss seiner Adresse entsprechen.",
              hint: "NC-Objekte aus der Auswahl entfernen oder die passende Meldeklasse wählen.",
              target: { field: "notificationClass" },
            },
          ],
        });
      }
      const updated = await this.devices.bulkUpdate(
        tx,
        actorOf(context),
        controllerId,
        rows.map((row) => row.id),
        change,
      );
      const deviceIds = [...new Set(rows.map((row) => row.fieldDeviceId))];
      // Neue Geräteversion: ein Speicherstand von vorher darf die Massenänderung nicht zurückschreiben.
      await this.devices.touchDevices(tx, deviceIds);
      await this.refreshOverrides(tx, scope.value, deviceIds);
      return ok({ updated });
    });
  }

  /** Überschreibungen der Geräte nach einer Massenänderung neu bestimmen. */
  private async refreshOverrides(
    tx: TenantTx,
    scope: ControllerScope,
    deviceIds: ReadonlyArray<string>,
  ): Promise<void> {
    const templateCache = new Map<string, CatalogTemplate | undefined>();
    const cache = new Map<string, Catalog>();
    for (const id of deviceIds) {
      const device = await this.devices.find(tx, id);
      const plant = device === undefined ? undefined : await this.plants.find(tx, device.plantId);
      const catalog =
        device === undefined
          ? undefined
          : await this.catalogById(tx, cache, device.catalogVersionId);
      const template =
        device === undefined
          ? undefined
          : await this.deviceTemplate(tx, device, catalog, templateCache);
      if (
        device === undefined ||
        plant === undefined ||
        catalog === undefined ||
        template === undefined
      ) {
        continue;
      }
      const objects = await this.devices.objects(tx, id);
      const ga = await this.gaDevice(tx, scope, device.mstpDeviceId);
      const textIndividual = device.textIndividual ?? undefined;
      const materialized = materializeDevice(
        {
          template,
          name: this.nameParts(scope, ga, plant.code, device),
          systemPartApparatusText: deviceDesignationText(
            catalog.content.systemParts,
            catalog.content.apparatus,
            device,
            template,
          ),
          textIndividual,
          enabledOptionals: new Set(device.enabledOptionals),
          placeholderValues: device.placeholderValues,
          objectValues: Object.fromEntries(
            objects.map((object) => [
              objectAddress(object.type, object.address),
              valuesOf(toBacnetObject(object), textIndividual),
            ]),
          ),
          customObjects: [],
        },
        scope.scheme,
      );
      if (!materialized.ok) {
        continue;
      }
      const byAddress = new Map(
        materialized.value.objects.map((object) => [
          objectAddress(object.type, object.address),
          object,
        ]),
      );
      await this.devices.setOverrides(
        tx,
        objects.flatMap((object) => {
          const fresh = byAddress.get(objectAddress(object.type, object.address));
          return fresh === undefined ? [] : [{ id: object.id, overrides: fresh.overrides }];
        }),
      );
    }
  }

  // ── Prüfregeln ────────────────────────────────────────────────────────────

  /** Befunde eines Geräts aus den Prüfregeln des ganzen Controllers (Kapitel 5). */
  private async findingsFor(
    tx: TenantTx,
    scope: ControllerScope,
    deviceId: string,
  ): Promise<ReadonlyArray<Finding>> {
    const result = await this.controllerFindings(tx, scope, { onlyDevice: deviceId });
    const name = result.names.get(deviceId);
    return name === undefined
      ? []
      : result.findings.filter((finding) => finding.target.fieldDevice === name);
  }

  /** Feldgeräte eines Controllers mit ihren Namen (Pflichtenheft 3.3). */
  private async deviceNames(
    tx: TenantTx,
    scope: ControllerScope,
  ): Promise<{
    readonly rows: ReadonlyArray<FieldDeviceRow & { readonly plantCode: number }>;
    readonly names: ReadonlyMap<string, string>;
    readonly gaCache: ReadonlyMap<string | null, string>;
  }> {
    const rows = await this.devices.listByController(tx, scope.controller);
    const names = new Map<string, string>();
    const gaCache = new Map<string | null, string>();
    for (const row of rows) {
      const cached = gaCache.get(row.mstpDeviceId);
      const ga = cached ?? (await this.gaDevice(tx, scope, row.mstpDeviceId));
      gaCache.set(row.mstpDeviceId, ga);
      names.set(row.id, deviceName(scope, ga, row));
    }
    return { rows, names, gaCache };
  }

  /**
   * Zugriff auf einen Controller ohne Prüfregeln (M9): Rolle und Feldgerätenamen, z. B. für Kommentare und
   * Historie. Läuft in der Transaktion des Aufrufers.
   */
  async controllerAccess(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ControllerAccess, FieldDeviceError>> {
    const scope = await this.scope(tx, context, controllerId);
    if (!scope.ok) {
      return scope;
    }
    const { names, rows } = await this.deviceNames(tx, scope.value);
    return ok({
      controller: scope.value.controller,
      role: scope.value.role,
      deviceNames: names,
      deviceRows: rows,
      scheme: scope.value.scheme,
    });
  }

  /**
   * Prüfregeln über den ganzen Controller, je MS/TP-Gerät eine Liste (Kapitel 5). Mit `onlyDevice` nur die
   * Liste dieses Geräts, damit Speichern schnell bleibt. Nur bei der Fehlersuche mit
   * `candidates` können Objekte unbeteiligter Geräte fehlen.
   */
  private async controllerFindings(
    tx: TenantTx,
    scope: ControllerScope,
    {
      onlyDevice,
      candidates,
    }: { readonly onlyDevice?: string; readonly candidates?: ObjectFilter } = {},
  ): Promise<{
    readonly findings: ReadonlyArray<Finding>;
    readonly names: ReadonlyMap<string, string>;
    readonly rows: ReadonlyArray<FieldDeviceRow & { readonly plantCode: number }>;
    readonly objects: ReadonlyArray<BacnetObjectRow>;
    readonly matches: ReadonlySet<string> | undefined;
  }> {
    const { rows, names, gaCache } = await this.deviceNames(tx, scope);
    const { objects, matches } = await this.devices.objectsForChecks(
      tx,
      scope.controller,
      candidates,
    );
    const target = onlyDevice === undefined ? undefined : rows.find((row) => row.id === onlyDevice);
    if (
      (onlyDevice !== undefined && target === undefined) ||
      (candidates && objects.length === 0)
    ) {
      return { findings: [], names, rows, objects, matches };
    }
    const ip = normalizeIpv4(scope.controller.ipAddress);
    const duplicates = new Set<string>();
    if (
      candidates === undefined &&
      ip.ok &&
      (await this.controllers.ipTaken(tx, scope.controller.tenantId, ip.value, scope.controller.id))
    ) {
      duplicates.add(ip.value);
    }
    const findings = [
      ...checkControllerHeader(await this.gaDevice(tx, scope, null), {
        // Ein Controller hat immer einen Schrank (Fremdschlüssel); PR-21 greift erst beim Import.
        cabinetNumber: formatCabinetNumber({
          buildingGroup: scope.buildingGroup,
          firstPlant: scope.cabinet.firstPlant,
          suffix: scope.cabinet.suffix,
        }),
        header: {
          deviceInstance: scope.controller.deviceInstance,
          description: scope.controller.description ?? "",
          location: scope.controller.location ?? "",
          ipAddress: scope.controller.ipAddress ?? "",
          subnetMask: scope.controller.subnetMask ?? "",
          gateway: scope.controller.gateway ?? "",
        },
        // PR-09 wird durch sps_controller_instance_uq bereits beim Schreiben erzwungen.
        tenant: { deviceInstances: new Set(), ipAddresses: duplicates },
      }),
    ];
    if (!scope.iws || rows.length === 0) {
      return { findings, names, rows, objects, matches };
    }
    const byDevice = new Map<string, Array<BacnetObjectRow>>();
    for (const object of objects) {
      const list = byDevice.get(object.fieldDeviceId);
      if (list === undefined) {
        byDevice.set(object.fieldDeviceId, [object]);
      } else {
        list.push(object);
      }
    }
    const cache = new Map<string, Catalog>();
    const latest = await this.catalog.latestPublished(tx);
    const groups = new Map<string | null, Array<FieldDeviceRow & { readonly plantCode: number }>>();
    for (const row of rows) {
      if (target !== undefined && row.mstpDeviceId !== target.mstpDeviceId) {
        continue;
      }
      const group = groups.get(row.mstpDeviceId);
      if (group === undefined) {
        groups.set(row.mstpDeviceId, [row]);
      } else {
        group.push(row);
      }
    }
    // Projektvorlagen prüfen gegen ihre aktuelle Revision; im Prüfbericht mit Variante (PR-19, ADR 0006).
    const projectTemplates = await this.projectTemplates.findMany(
      tx,
      rows.flatMap((row) => (row.projectTemplateId === null ? [] : [row.projectTemplateId])),
    );
    const projectLabels = new Map(
      [...projectTemplates.values()].map((row) => [
        row.id,
        { label: projectTemplateLabel(row.pattern, row.variant), revision: row.revision },
      ]),
    );
    const latestContent =
      latest === undefined ? undefined : await this.catalog.content(tx, latest.id);
    if (latest && latestContent) {
      cache.set(latest.id, { version: latest, content: latestContent });
    }
    // PR-01 gilt auch für namensgleiche Geräte ausserhalb des Filters. Die erste
    // Katalogversion des ursprünglichen Blatts bleibt für PR-14 und PR-15 massgebend.
    const selectedNames = matches
      ? new Set(objects.map((row) => names.get(row.fieldDeviceId)))
      : undefined;
    for (const [mstpDeviceId, group] of groups) {
      const relevant = selectedNames
        ? group.filter((row) => selectedNames.has(names.get(row.id)))
        : group;
      if (!relevant.length) {
        continue;
      }
      const first = group[0];
      const catalog =
        first === undefined
          ? await this.catalogForCabinet(tx, scope.cabinet.id)
          : await this.catalogById(tx, cache, first.catalogVersionId);
      if (catalog === undefined) {
        continue;
      }
      const current = latestContent ?? catalog.content;
      const ga = gaCache.get(mstpDeviceId) ?? (await this.gaDevice(tx, scope, mstpDeviceId));
      const fieldDevices: Array<FieldDevice> = relevant.map((row) => ({
        plant: row.plantCode,
        systemPart: row.systemPart,
        apparatus: row.apparatus,
        position: row.position,
        roomNumber: row.roomNumber ?? undefined,
        textIndividual: row.textIndividual ?? undefined,
        bmk: row.bmk ?? undefined,
        responsibility: row.responsibility,
        template: {
          pattern:
            row.projectTemplateId === null
              ? row.templatePattern
              : (projectLabels.get(row.projectTemplateId)?.label ?? row.templatePattern),
          version: row.templateVersion,
        },
        enabledOptionals: row.enabledOptionals,
        placeholderValues: row.placeholderValues,
        specification: row.specification,
        objects: (byDevice.get(row.id) ?? []).map(toBacnetObject),
      }));
      const deviations = new Map(
        relevant.map((row) => [names.get(row.id) ?? "", deviationsOf(byDevice.get(row.id) ?? [])]),
      );
      findings.push(
        ...checkControllerDevices({
          scheme: scope.scheme,
          name: {
            iws: scope.iws,
            buildingGroup: scope.buildingGroup,
            firstPlant: scope.cabinet.firstPlant,
            gaDevice: ga,
          },
          fieldDevices,
          catalog: {
            b4: current.combinations.map((entry) => ({ ...entry })),
            stateTexts: new Set(catalog.content.stateTexts.map((entry) => entry.text)),
            notificationClasses: new Set(
              catalog.content.notificationClasses.map((entry) => entry.number),
            ),
            templateVersions: new Map([
              ...current.templates.map((entry) => [entry.pattern, entry.version] as const),
              ...[...projectLabels.values()].map((entry) => [entry.label, entry.revision] as const),
            ]),
          },
          deviations,
        }),
      );
    }
    return { findings, names, rows, objects, matches };
  }

  /**
   * B5-Modell eines Controllers (Pflichtenheft 6.4, ADR 0005): ein Blatt pro GA-Gerät (Controller und MS/TP-Geräte),
   * Anlagen in der Reihenfolge ihrer Nummer, Texte aus der Katalogversion des Schranks. Läuft in der Transaktion des
   * Aufrufers, z. B. eines Exportauftrags oder einer Freigabe.
   */
  async exportModel(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ControllerExport, FieldDeviceError>> {
    const scope = await this.scope(tx, context, controllerId);
    if (!scope.ok) {
      return scope;
    }
    const catalog = await this.catalogForCabinet(tx, scope.value.cabinet.id);
    return ok({
      buildingGroup: scope.value.buildingGroup,
      firstPlant: scope.value.cabinet.firstPlant,
      suffix: scope.value.cabinet.suffix,
      sheets: await this.b5Of(tx, scope.value, catalog?.content),
      catalog: catalog?.content,
      catalogVersionId: catalog?.version.id,
    });
  }

  /** Darf das Konto den Schaltschrank sehen? Leichte Prüfung ohne Daten, z. B. vor einem Exportauftrag. */
  async cabinetAccess(
    tx: TenantTx,
    context: TenantContext,
    cabinetId: string,
  ): Promise<Result<undefined, FieldDeviceError>> {
    const cabinet = await this.cabinets.find(tx, cabinetId, context.tenantId);
    if (cabinet === undefined) {
      return err(NOT_FOUND);
    }
    const assignments =
      (await this.projects.assignmentsFor(tx, context, [cabinet.id])).get(cabinet.id) ?? [];
    return cabinetRole(context.member, assignments) === undefined ? err(NOT_FOUND) : ok(undefined);
  }

  /**
   * B5-Export eines Schaltschranks (Pflichtenheft 6.4): alle Controller mit ihren GA-Geräten und die Katalogversion
   * des Schranks für die Beilagen. Wer den Schrank nicht sehen darf, erhält NOT_FOUND.
   */
  async cabinetExport(
    tx: TenantTx,
    context: TenantContext,
    cabinetId: string,
  ): Promise<Result<CabinetExport, FieldDeviceError>> {
    const cabinet = await this.cabinets.find(tx, cabinetId, context.tenantId);
    if (cabinet === undefined) {
      return err(NOT_FOUND);
    }
    const assignments =
      (await this.projects.assignmentsFor(tx, context, [cabinet.id])).get(cabinet.id) ?? [];
    if (cabinetRole(context.member, assignments) === undefined) {
      return err(NOT_FOUND);
    }
    const group = await this.groups.find(tx, cabinet.buildingGroupId);
    // Katalog einmal pro Schrank, nicht pro Controller.
    const catalog = await this.catalogForCabinet(tx, cabinet.id);
    const sheets: Array<B5Controller> = [];
    for (const controller of await this.controllers.listByCabinet(
      tx,
      cabinet.id,
      context.tenantId,
    )) {
      const scope = await this.scope(tx, context, controller.id);
      if (scope.ok) {
        sheets.push(...(await this.b5Of(tx, scope.value, catalog?.content)));
      }
    }
    return ok({
      buildingGroup: group?.number ?? 0,
      firstPlant: cabinet.firstPlant,
      suffix: cabinet.suffix,
      sheets,
      catalog: catalog?.content,
      catalogVersionId: catalog?.version.id,
    });
  }

  private async b5Of(
    tx: TenantTx,
    scope: ControllerScope,
    content: CatalogContent | undefined,
  ): Promise<ReadonlyArray<B5Controller>> {
    const { rows, names, gaCache } = await this.deviceNames(tx, scope);
    const objects = await this.devices.objectsOfController(tx, scope.controller);
    const references = b2ReferenceLookup(content?.stateTexts ?? []);
    const byDevice = new Map<string, Array<BacnetObjectRow>>();
    for (const object of objects) {
      const list = byDevice.get(object.fieldDeviceId);
      if (list === undefined) {
        byDevice.set(object.fieldDeviceId, [object]);
      } else {
        list.push(object);
      }
    }
    const iws =
      scope.iws === undefined
        ? "????"
        : `${scope.iws.letter}${String(scope.iws.number).padStart(3, "0")}`;

    const cabinetNumber = formatCabinetNumber({
      buildingGroup: scope.buildingGroup,
      firstPlant: scope.cabinet.firstPlant,
      suffix: scope.cabinet.suffix,
    }).replaceAll(" ", "_");
    // Ein Blatt pro Controller und MS/TP-Gerät, auch ohne Feldgeräte (Pflichtenheft 6.4).
    const mstpSheets = new Map<string, string>();
    for (const mstp of await this.mstp.listByControllers(
      tx,
      [scope.controller.id],
      scope.controller.tenantId,
    )) {
      const ga = formatGaDevice(scope.controller.letter, mstp.letter, mstp.deviceTypeLetter);
      if (ga.ok) {
        mstpSheets.set(ga.value, mstp.name);
      }
    }
    const direct = controllerGaDevice(scope.controller.letter);
    const gaDevices = [...new Set([direct, ...mstpSheets.keys(), ...gaCache.values()])].toSorted();
    return gaDevices.map((ga) => {
      const deviceRows = rows.filter((row) => (gaCache.get(row.mstpDeviceId) ?? direct) === ga);
      const plants = [...scope.plants]
        .toSorted((left, right) => left.code - right.code)
        .flatMap((plant) => {
          const devices = deviceRows.filter((row) => row.plantId === plant.id);
          return devices.length === 0 && plant.code !== scope.cabinet.firstPlant
            ? []
            : [
                {
                  code: plant.code,
                  name: plant.name,
                  devices: devices.map((row) =>
                    b5Device(row, plant.code, names, byDevice, content, references),
                  ),
                },
              ];
        });
      const headerName = buildDeviceName(
        {
          iws: scope.iws ?? { letter: "", number: 0 },
          buildingGroup: scope.buildingGroup,
          plant: scope.cabinet.firstPlant,
          gaDevice: ga,
        },
        scope.scheme,
      );
      return {
        gaDevice: ga,
        cabinetNumber,
        deviceName: headerName.ok ? headerName.value : "",
        deviceInstance: scope.controller.deviceInstance ?? undefined,
        // Der B5-Import liest C6 als Bezeichnung des jeweiligen MS/TP-Geräts.
        description: mstpSheets.get(ga) ?? scope.controller.description ?? "",
        location: scope.controller.location ?? "",
        ipAddress: scope.controller.ipAddress ?? "",
        subnetMask: scope.controller.subnetMask ?? "",
        gateway: scope.controller.gateway ?? "",
        iws,
        buildingGroup: scope.buildingGroup,
        firstPlant: scope.cabinet.firstPlant,
        plants,
      };
    });
  }

  /**
   * Stand eines Controllers für Prüfen, Einreichen und Revisionen (M9): Rolle, alle Befunde, alle Objekte mit
   * Feldgerätename. Läuft in der Transaktion des Aufrufers.
   */
  async controllerReview(
    tx: TenantTx,
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ControllerReview, FieldDeviceError>> {
    const scope = await this.scope(tx, context, controllerId);
    if (!scope.ok) {
      return scope;
    }
    const result = await this.controllerFindings(tx, scope.value);
    return ok({
      controller: scope.value.controller,
      role: scope.value.role,
      findings: result.findings,
      devices: result.rows.map((row) => ({ row, name: result.names.get(row.id) ?? row.id })),
      objects: result.objects.map((row) => ({
        row,
        deviceName: result.names.get(row.fieldDeviceId) ?? "",
      })),
    });
  }

  /** Nach dem Schreiben prüfen; blockierende Befunde beim Speichern rollen alles zurück (Kapitel 5). */
  private async checkSaved(
    tx: TenantTx,
    scope: ControllerScope,
    deviceId: string,
  ): Promise<Result<undefined, FieldDeviceError>> {
    const findings = await this.findingsFor(tx, scope, deviceId);
    const blocking = blockingFindings(findings, "save");
    return blocking.length === 0 ? ok(undefined) : err({ code: "RULES", findings: blocking });
  }
}

/** Wert einer Massenänderung gegen B2 und B3 prüfen (PR-14). */
function bulkFinding(change: BulkField, content: CatalogContent): Finding | undefined {
  if (
    change.field === "stateText" &&
    change.value !== null &&
    /[^\s;-]/.test(change.value) &&
    !content.stateTexts.some((entry) => entry.text === change.value)
  ) {
    return {
      rule: "PR-14",
      severity: "blocks-save",
      message: `Zustandstext «${change.value}» fehlt in B2.`,
      hint: "Einen Zustandstext aus B2 wählen.",
      target: { field: "stateText" },
    };
  }
  if (
    change.field === "notificationClass" &&
    change.value !== null &&
    !content.notificationClasses.some((entry) => entry.number === change.value)
  ) {
    return {
      rule: "PR-14",
      severity: "blocks-save",
      message: `Meldeklasse ${change.value} fehlt in B3.`,
      hint: "Eine Meldeklasse aus B3 wählen.",
      target: { field: "notificationClass" },
    };
  }
  return undefined;
}

function nameOf(
  list: ReadonlyArray<{ readonly code: string; readonly name: string }>,
  code: string,
): string {
  return list.find((entry) => entry.code === code)?.name ?? code;
}

function countOpen(text: string | null): number {
  return text === null ? 0 : countPlaceholders(text);
}

function deviceName(
  scope: ControllerScope,
  gaDevice: string,
  row: {
    readonly plantCode: number;
    readonly systemPart: string;
    readonly apparatus: string;
    readonly position: number;
  },
): string {
  const name = buildFieldDeviceName(
    {
      iws: scope.iws ?? { letter: "", number: 0 },
      buildingGroup: scope.buildingGroup,
      plant: row.plantCode,
      gaDevice,
      systemPart: row.systemPart,
      apparatus: row.apparatus,
      position: row.position,
    },
    scope.scheme,
  );
  return name.ok ? name.value : "";
}

function optionalsOf(template: CatalogTemplate): DeviceDetail["optionals"] {
  return template.objects
    .filter((object) => object.optional)
    .map((object) => ({
      address: objectAddress(object.type, object.address),
      textFix: object.textFix,
      group: object.optionalGroup,
    }));
}

function deviationsOf(objects: ReadonlyArray<BacnetObjectRow>): ReadonlyArray<Deviation> {
  return objects.flatMap((object): ReadonlyArray<Deviation> => {
    const address = objectAddress(object.type, object.address);
    if (object.origin === "custom") {
      return [{ kind: "custom-object", address }];
    }
    return object.overrides.map((field) => ({
      kind: "overridden",
      address,
      field,
      templateValue: undefined,
      value: undefined,
    }));
  });
}

function editableScopes(scope: ControllerScope): ReadonlyArray<EditScope> {
  return (["structure", "p-object", "u-object", "execution-data"] as const).filter((edit) =>
    canEdit(scope.role, scope.controller.status, edit),
  );
}

function stateOf(device: FieldDeviceRow) {
  return {
    plantId: device.plantId,
    systemPart: device.systemPart,
    apparatus: device.apparatus,
    position: device.position,
    roomNumber: device.roomNumber ?? undefined,
    textIndividual: device.textIndividual ?? undefined,
    responsibility: device.responsibility,
    enabledOptionals: device.enabledOptionals,
    bmk: device.bmk ?? undefined,
    placeholderValues: device.placeholderValues,
    specification: { ...device.specification },
  };
}

/** Vorlage für die Anzeige: Muster, bei Projektvorlagen mit Variante (FA-410). */
function labelOf(
  row: Pick<FieldDeviceRow, "projectTemplateId" | "templatePattern">,
  templates: ReadonlyMap<string, { readonly pattern: string; readonly variant: number }>,
): string {
  const template =
    row.projectTemplateId === null ? undefined : templates.get(row.projectTemplateId);
  return template === undefined
    ? row.templatePattern
    : projectTemplateLabel(template.pattern, template.variant);
}

function valuesOfDevice(device: FieldDeviceRow): FieldDeviceValues {
  return {
    controllerId: device.controllerId,
    mstpDeviceId: device.mstpDeviceId,
    plantId: device.plantId,
    systemPart: device.systemPart,
    apparatus: device.apparatus,
    position: device.position,
    roomNumber: device.roomNumber,
    textIndividual: device.textIndividual,
    bmk: device.bmk,
    responsibility: device.responsibility,
    catalogVersionId: device.catalogVersionId,
    templatePattern: device.templatePattern,
    templateVersion: device.templateVersion,
    projectTemplateId: device.projectTemplateId,
    enabledOptionals: device.enabledOptionals,
    placeholderValues: device.placeholderValues,
    specification: device.specification,
    // Ein Duplikat behält die Bezeichnung aus der Datei (6.2).
    systemPartText: device.systemPartText,
    apparatusText: device.apparatusText,
  };
}

function saveInputOf(device: FieldDeviceRow, objects: ReadonlyArray<BacnetObjectRow>): SaveInput {
  const textIndividual = device.textIndividual ?? undefined;
  return {
    version: device.version,
    position: device.position,
    textIndividual: device.textIndividual,
    roomNumber: device.roomNumber,
    bmk: device.bmk,
    responsibility: device.responsibility,
    enabledOptionals: device.enabledOptionals,
    placeholderValues: device.placeholderValues,
    specification: device.specification,
    objectValues: {},
    customObjects: customValuesOf(objects, textIndividual),
  };
}

/** Gespeicherte Vorlagenobjekte als Änderungen, damit Abweichungen erhalten bleiben (FA-512). */
function templateValuesOf(
  objects: ReadonlyArray<BacnetObjectRow>,
  textIndividual: string | undefined,
): Readonly<Record<string, ObjectValues>> {
  return Object.fromEntries(
    objects.flatMap((object) =>
      object.origin === "template"
        ? [
            [
              objectAddress(object.type, object.address),
              valuesOf(toBacnetObject(object), textIndividual),
            ] as const,
          ]
        : [],
    ),
  );
}

/** Eigene Objekte als Eingabe für `materializeDevice` (FA-507). */
function customValuesOf(
  objects: ReadonlyArray<BacnetObjectRow>,
  textIndividual: string | undefined,
): ReadonlyArray<CustomObjectValues> {
  return objects.flatMap((object) =>
    object.origin === "custom"
      ? [
          {
            ...valuesOf(toBacnetObject(object), textIndividual),
            type: object.type,
            address: object.address,
          },
        ]
      : [],
  );
}
