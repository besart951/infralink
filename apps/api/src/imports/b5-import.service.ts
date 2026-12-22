import type {
  B5GaDevice,
  NamingScheme,
  B5Issue,
  CustomObjectValues,
  ObjectValues,
  B5ImportPlan,
  B5PlannedDevice,
  B5PlannedVariant,
  B5ReadController,
  B5ReadObject,
  BacnetObject,
  CabinetNumber,
  Result,
} from "@infralink/domain";
import {
  assertNever,
  captureB5Reference,
  CATALOG_SHEET_NAMES,
  readStateTexts,
  b5ControllerRows,
  designationName,
  auditB5Counters,
  b2ReferenceLookup,
  b5StateLabel,
  b5CustomObject,
  b5FileValue,
  b5DifferenceRecord,
  cabinetRole,
  canEditMasterData,
  canEditStructure,
  canManageProjects,
  checkPlantInCabinet,
  MEDIA_PLANT_CODE,
  validatePlantNumber,
  err,
  isB5MergeField,
  isValidDeviceInstance,
  normalizeNetworkField,
  b5ControllerVlans,
  objectAddress,
  controllerGaDevice,
  parseB5GaDevice,
  formatIwsSegment,
  formatRoomCode,
  hwPointsText,
  isRoomOrZone,
  b5RoomProposals,
  nextProjectVariant,
  ok,
  parseB5Iws,
  parseCabinetNumber,
  planB5Import,
  projectTemplateLabel,
  readB5ControllerSheet,
  withoutLeadingZeros,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inSavepoint, recordChange, withCollapsedEvents } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantResult } from "../db/tenant-transactions.ts";
import { toBacnetObject } from "../devices/field-device.repository.ts";
import type { ImportedStamp } from "../devices/field-device.repository.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { StructureService } from "../structure/structure.service.ts";
import type { StructureError } from "../structure/structure.service.ts";
import type { FieldDeviceError } from "../devices/field-device.service.ts";
import { ProjectTemplateRepository } from "../project-templates/project-template.repository.ts";
import type { Actor } from "../structure/actor.ts";
import {
  BuildingGroupIwsRepository,
  BuildingGroupRepository,
} from "../structure/building-group.repository.ts";
import type { BuildingGroupRow } from "../structure/building-group.repository.ts";
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import type { CabinetRow } from "../structure/cabinet.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import type {
  ControllerHeader,
  ControllerRow,
  MstpRow,
} from "../structure/controller.repository.ts";
import { IwsCodeRepository } from "../structure/iws-code.repository.ts";
import type { IwsCodeRow } from "../structure/iws-code.repository.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { PlantRepository, RoomRepository } from "../structure/plant.repository.ts";
import type { PlantRow } from "../structure/plant.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { ProjectRow } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { B5ImportRepository } from "./b5-import.repository.ts";
import type { ExistingDevice } from "./b5-import.repository.ts";
import { readSheetsStartingWith } from "./workbook.ts";
import type { InputSheets } from "./workbook.ts";

const CONTROLLER_SHEET = "Projekt Controller";

export type B5ImportFailure =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "NOT_A_WORKBOOK" }
  | { readonly code: "NO_CONTROLLER_SHEETS" }
  | { readonly code: "NO_CATALOG" }
  | { readonly code: "CHECKSUM" }
  | { readonly code: "BLOCKED"; readonly reasons: ReadonlyArray<string> }
  /** Struktur oder Projektvorlage liess sich nicht anlegen: nichts übernommen (Pflichtenheft 6.2). */
  | { readonly code: "APPLY_FAILED"; readonly reasons: ReadonlyArray<string> };

/** Abweichendes Feld zwischen Datei und InfraLink (ADR 0007). */
type FieldDifference = {
  readonly key: string;
  readonly field: string;
  readonly file: string;
  readonly infralink: string;
  /** Wählbar im Abgleich; die Description folgt aus den Texten, Objekte nur in InfraLink bleiben (6.2). */
  readonly selectable: boolean;
};

type HeaderDifference = FieldDifference & {
  readonly field: keyof ControllerHeader | "deviceInstance";
};

/** Wahl im Abgleich: Grundwahl, Einzelwahlen pro Schlüssel und die Versionen zur Zeit der Vorschau (ADR 0007). */
export type B5Choices = {
  readonly default: "file" | "infralink";
  readonly fields: Readonly<Record<string, "file" | "infralink">>;
  readonly confirmedRooms?: Readonly<Record<string, string>> | undefined;
  readonly versions: {
    readonly devices: Readonly<Record<string, number>>;
    readonly controllers: Readonly<Record<string, number>>;
  };
};

export const KEEP_INFRALINK: B5Choices = {
  default: "infralink",
  fields: {},
  versions: { devices: {}, controllers: {} },
};

type DeviceStatus = "new" | "same" | "different" | "only-infralink";

type DeviceReport = {
  readonly name: string;
  readonly gaDevice: string;
  readonly status: DeviceStatus;
  readonly template: string;
  readonly version: number | undefined;
  /** Name der Person, die das Gerät gerade bearbeitet (FA-706); dann wird es nicht abgeglichen. */
  readonly lockedBy: string | undefined;
  /** Grund, warum die Datei für dieses Gerät nicht eindeutig ist; dann wird es nicht abgeglichen. */
  readonly note: string | undefined;
  readonly differences: ReadonlyArray<FieldDifference>;
};

type StructureItem = {
  readonly kind:
    | "building-group"
    | "iws-code"
    | "cabinet"
    | "plant"
    | "controller"
    | "mstp"
    | "room";
  readonly label: string;
  readonly exists: boolean;
};

export type B5ImportReport = {
  readonly b4: B5ImportPlan["b4"];
  readonly checksum: string;
  readonly catalogVersion: { readonly id: string; readonly label: string };
  readonly cabinet: string;
  readonly structure: ReadonlyArray<StructureItem>;
  readonly roomProposals: ReturnType<typeof b5RoomProposals>;
  readonly controllers: ReadonlyArray<{
    readonly gaDevice: string;
    readonly exists: boolean;
    readonly version: number | undefined;
    readonly differences: ReadonlyArray<HeaderDifference>;
  }>;
  readonly devices: ReadonlyArray<DeviceReport>;
  readonly variants: ReadonlyArray<{
    readonly label: string;
    readonly pattern: string;
    readonly exists: boolean;
    readonly newApparatus: boolean;
    readonly deviceCount: number;
    readonly objectCount: number;
  }>;
  readonly issues: ReadonlyArray<B5Issue>;
  /** Gründe, die eine Übernahme verhindern, z. B. fehlendes Recht auf Stammdaten. */
  readonly blockers: ReadonlyArray<string>;
  readonly objectCount: number;
  readonly applied:
    | {
        readonly devices: number;
        readonly objects: number;
        readonly variants: number;
        readonly structure: number;
        /** Vorhandene Feldgeräte und Controller mit Werten aus der Datei (Abgleich). */
        readonly updated: number;
        readonly skipped: ReadonlyArray<{ readonly name: string; readonly reason: string }>;
      }
    | undefined;
};

type Existing = {
  readonly group: BuildingGroupRow | undefined;
  readonly iws: IwsCodeRow | undefined;
  readonly cabinet: CabinetRow | undefined;
  readonly cabinetProject: string | undefined;
  readonly controllers: ReadonlyArray<ControllerRow>;
  readonly mstp: ReadonlyArray<MstpRow>;
  readonly plants: ReadonlyArray<PlantRow>;
  readonly devices: ReadonlyArray<ExistingDevice>;
};

// FA-209: Der zweite Buchstabe allein unterscheidet z. B. ABA und ABB nicht.
function matchingBus(
  devices: ReadonlyArray<MstpRow>,
  controllerId: string,
  bus: NonNullable<B5GaDevice["bus"]>,
) {
  return devices.find(
    (entry) =>
      entry.controllerId === controllerId &&
      entry.letter === bus.letter &&
      entry.deviceTypeLetter === bus.deviceTypeLetter,
  );
}

type Analysis = {
  readonly project: ProjectRow;
  readonly additions: ReadonlyMap<string, ControllerRow>;
  readonly sheetCodes: ReadonlyMap<string, B5GaDevice>;
  readonly vlans: ReadonlyMap<string, string>;
  readonly controllers: ReadonlyArray<B5ReadController>;
  readonly number: CabinetNumber;
  readonly catalogVersionId: string;
  readonly plan: B5ImportPlan;
  readonly nameCollisions: ReadonlySet<B5PlannedDevice>;
  readonly existing: Existing;
  readonly report: Omit<B5ImportReport, "applied">;
};

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function text(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Felder, die Datei und InfraLink pro Objekt vergleichen (Spalten B–BG). */
const OBJECT_FIELDS = [
  "description",
  "textFix",
  "textIndividual",
  "stateText",
  "notificationClass",
  "alarmDefinition",
  "gmsVisible",
  "refObject",
  "hwPoints",
  "unit",
  "remark",
  "bmk",
  "size",
  "responsibility",
] as const;

/** Effektive Excel-Spalten J, K und Q wie im B5-Export vergleichen (T-03). */
function designationColumns(
  object: Pick<BacnetObject, "designation">,
  device: { systemPartText: string; apparatusText: string },
) {
  return {
    systemPartText: object.designation?.systemPartText ?? device.systemPartText,
    apparatusText: object.designation?.apparatusText ?? device.apparatusText,
    columnQ:
      object.designation?.columnQ ??
      object.designation?.prefix ??
      device.systemPartText + " " + device.apparatusText,
  };
}

function objectDifferences(
  file: B5ReadObject,
  own: BacnetObject,
  source: ReturnType<typeof designationColumns>,
  target: ReturnType<typeof designationColumns>,
  reference: ReturnType<typeof b2ReferenceLookup>,
): ReadonlyArray<FieldDifference> {
  const labels = (["systemPartText", "apparatusText", "columnQ"] as const).flatMap((field) =>
    source[field] === target[field]
      ? []
      : [
          {
            key: file.objectName + "|" + field,
            field,
            file: source[field],
            infralink: target[field],
            selectable: false,
          },
        ],
  );
  return [
    ...labels,
    ...OBJECT_FIELDS.flatMap((field) => {
      let left = text(file[field]);
      let right = text(own[field]);
      if (field === "hwPoints") {
        left = hwPointsText(file.hwPoints);
        right = hwPointsText(own.hwPoints);
      } else if (field === "stateText") {
        left = b5StateLabel(
          file.stateText,
          { reference: file.stateTextReference, blank: file.blankState },
          reference,
        );
        right = b5StateLabel(own.stateText, own.stateSource, reference);
      }
      return left === right
        ? []
        : [
            {
              key: `${file.objectName}|${field}`,
              field,
              file: left,
              infralink: right,
              selectable: isB5MergeField(field),
            },
          ];
    }),
  ];
}

function stampOf(
  changedAt: Date | undefined,
  changedBy: string | undefined,
): ImportedStamp | undefined {
  return changedAt === undefined ? undefined : { changedAt, changedBy: changedBy ?? null };
}

type Skipped = { readonly gaDevice: string; readonly name: string; readonly reason: string };
type MergeOutcome = { readonly updated: number; readonly skipped: ReadonlyArray<Skipped> };

const COLLISION = "Zielname mehrfach belegt (PR-01)";

function nameChangeKey(source: string, target: string): string {
  return (
    "objectName|" +
    createHash("sha256")
      .update(JSON.stringify([source, target]))
      .digest("hex")
  );
}

function choiceOf(choices: B5Choices, key: string): "file" | "infralink" {
  return choices.fields[key] ?? choices.default;
}

function mergeFailure(error: FieldDeviceError): string {
  switch (error.code) {
    case "LOCKED":
      return `wird bearbeitet von ${error.holder.name} (FA-706)`;
    case "VERSION_CONFLICT":
      return "seit der Vorschau geändert";
    case "FORBIDDEN":
      return `keine Berechtigung für ${error.scope ?? "diesen Bereich"}`;
    case "RULES":
      return `Prüfregeln: ${error.findings.map((finding) => finding.rule).join(", ")}`;
    case "MATERIALIZE":
      return "Objekte lassen sich so nicht bilden (z. B. Adresse doppelt, PR-12)";
    case "NOT_FOUND":
      return "nicht mehr vorhanden";
    default:
      return error.code;
  }
}

function headerFailure(error: StructureError): string {
  switch (error.code) {
    case "CONTROLLER_LOCKED":
      return "Controller ist freigegeben bzw. gesperrt";
    case "FORBIDDEN":
      return "keine Berechtigung";
    case "VERSION_CONFLICT":
      return "seit der Vorschau geändert";
    case "PR-09":
      return "Device Instance ungültig oder vergeben (PR-09)";
    case "PR-10":
      return "Netzadresse ungültig (PR-10)";
    case "INVALID_VLAN":
      return "VLAN-ID muss eine ganze Zahl von 1 bis 4094 sein";
    default:
      return error.code;
  }
}

function failed(reason: string): Result<never, B5ImportFailure> {
  return err({ code: "APPLY_FAILED", reasons: [reason] });
}

function deviceFailure(error: FieldDeviceError): string {
  if (error.code === "DUPLICATE" && error.constraint === "bacnet_object_name_uq") {
    return COLLISION;
  }
  return error.code;
}

/**
 * Rechte, Sperre und fehlender Bestand betreffen den ganzen Import und rollen zurück; Fehler aus der Datei
 * (doppelter Name, Regeln, Vorlage) betreffen nur das Gerät und stehen unter «Nicht übernommen».
 */
function fatalDeviceFailure(error: FieldDeviceError): boolean {
  switch (error.code) {
    case "FORBIDDEN":
    case "LOCKED":
    case "NOT_FOUND":
    case "NO_CATALOG":
    case "VERSION_CONFLICT":
    case "PLANT_NOT_CONTROLLED":
    case "ROOM_MISSING":
      return true;
    case "DUPLICATE":
    case "INVALID_REFERENCE":
    case "CHECK_FAILED":
    case "TEMPLATE_MISMATCH":
    case "PR-06":
    case "NO_FREE_POSITION":
    case "MATERIALIZE":
    case "RULES":
    case "UP_TO_DATE":
      return false;
    default: {
      const unknown: never = error;
      return unknown;
    }
  }
}

/**
 * Import bestehender B5-Dateien (Pflichtenheft 6.2, ADR 0005, ADR 0007): Vorschau mit Prüfbericht und Abgleich,
 * Übernahme mit Prüfsumme in einer Transaktion. Fehlende Struktur entsteht aus der Datei; vorhandene Feldgeräte
 * zeigt der Bericht mit ihren Abweichungen.
 */
@Injectable()
export class B5ImportService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly reads: B5ImportRepository,
    private readonly names: ObjectNameRepository,
    private readonly projects: ProjectRepository,
    private readonly catalog: CatalogRepository,
    private readonly groups: BuildingGroupRepository,
    private readonly groupIws: BuildingGroupIwsRepository,
    private readonly iwsCodes: IwsCodeRepository,
    private readonly cabinets: CabinetRepository,
    private readonly plants: PlantRepository,
    private readonly rooms: RoomRepository,
    private readonly controllers: ControllerRepository,
    private readonly mstp: MstpRepository,
    private readonly templates: ProjectTemplateRepository,
    private readonly requests: B4RequestRepository,
    private readonly devices: FieldDeviceService,
    private readonly structureService: StructureService,
    private readonly locks: LockRepository,
  ) {}

  async run(
    context: TenantContext,
    projectId: string,
    file: Buffer,
    apply: { readonly checksum: string; readonly choices: B5Choices } | undefined,
  ): Promise<Result<B5ImportReport, B5ImportFailure>> {
    const sheets = await readSheetsStartingWith(file, CONTROLLER_SHEET, [
      CATALOG_SHEET_NAMES.stateTexts,
      CATALOG_SHEET_NAMES.designations,
    ]);
    if (!sheets.ok) {
      return err({ code: "NOT_A_WORKBOOK" });
    }
    const controllerSheets = sheets.value.filter((sheet) =>
      sheet.name.startsWith(CONTROLLER_SHEET),
    );
    if (controllerSheets.length === 0) {
      return err({ code: "NO_CONTROLLER_SHEETS" });
    }
    const checksum = createHash("sha256").update(file).digest("hex");
    if (apply !== undefined && apply.checksum !== checksum) {
      return err({ code: "CHECKSUM" });
    }
    return inTenantResult(
      this.database.db,
      context.tenantId,
      async (tx): Promise<Result<B5ImportReport, B5ImportFailure>> => {
        const scheme = await this.names.namingScheme(tx, context.tenantId);
        const read = controllerSheets.map((sheet) => {
          const result = readB5ControllerSheet(sheet.name, sheet.rows, scheme);
          const findings = auditB5Counters(sheet.rows, scheme.separator).findings;
          const checks = findings.map<B5Issue>(({ row, message, kind }) => ({
            sheet: sheet.name,
            row,
            message,
            severity: kind === "hardware" ? "error" : "warning",
          }));
          return {
            controller: result.controller,
            issues: [...result.issues, ...checks],
            blockers: [
              ...result.blockers,
              ...[...checks, ...result.issues.filter((entry) => entry.row <= 11)].flatMap((check) =>
                check.severity === "error"
                  ? [check.sheet + " Zeile " + check.row + " " + check.message]
                  : [],
              ),
            ],
          };
        });
        const analysis = await this.analyze(
          tx,
          context,
          projectId,
          scheme,
          read.map((entry) => entry.controller),
          read.flatMap((entry) => entry.issues),
          read.flatMap((entry) => entry.blockers),
          checksum,
        );
        if (!analysis.ok) {
          return analysis;
        }
        if (apply === undefined) {
          return ok({ ...analysis.value.report, applied: undefined });
        }
        if (analysis.value.report.blockers.length > 0) {
          return err({ code: "BLOCKED", reasons: analysis.value.report.blockers });
        }
        const applied = await this.apply(tx, context, analysis.value, apply.choices, sheets.value);
        return applied.ok ? ok({ ...analysis.value.report, applied: applied.value }) : applied;
      },
    );
  }

  private async analyze(
    tx: TenantTx,
    context: TenantContext,
    projectId: string,
    scheme: NamingScheme,
    controllers: ReadonlyArray<B5ReadController>,
    readIssues: ReadonlyArray<B5Issue>,
    blockers: Array<string>,
    checksum: string,
  ): Promise<Result<Analysis, B5ImportFailure>> {
    const project = await this.projects.find(tx, projectId);
    const assignments =
      project === undefined
        ? []
        : await this.projects.assignmentsForProject(tx, context.userId, projectId);
    const role = project === undefined ? undefined : cabinetRole(context.member, assignments);
    if (project === undefined || role === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    // Importieren darf, wer im Projekt Feldgeräte und Struktur anlegt: Bauherr, Planer in Phase 3 (6.2).
    if (project.status !== "open" || !canEditStructure(context.member, assignments)) {
      return err({ code: "FORBIDDEN" });
    }
    const [first] = controllers;
    if (first === undefined) {
      return err({ code: "NO_CONTROLLER_SHEETS" });
    }
    const parsedNumber = parseCabinetNumber(first.cabinetNumber);
    const number: CabinetNumber = parsedNumber.ok
      ? parsedNumber.value
      : { buildingGroup: first.buildingGroup, firstPlant: first.firstPlant, suffix: 0 };
    if (!parsedNumber.ok) {
      blockers.push(`Schaltschrank-Nr. «${first.cabinetNumber}» ist ungültig (PR-09).`);
    }
    const sheetCodes = new Map<string, B5GaDevice>();
    for (const controller of controllers) {
      const ga = controller.gaDevice;
      const parsed = parseB5GaDevice(ga);
      if (!parsed.ok) {
        switch (parsed.error) {
          case "format":
            blockers.push(
              `${controller.sheet}: GA-Gerät in C2 muss aus drei Grossbuchstaben bestehen (PR-02).`,
            );
            break;
          case "unassigned":
            blockers.push(
              `${controller.sheet}: GA-Gerät ${ga} lässt sich keiner SPS und keinem MS/TP-Gerät zuordnen (FA-209).`,
            );
            break;
          default:
            assertNever(parsed.error);
        }
      } else if (sheetCodes.has(ga)) {
        blockers.push(
          `${controller.sheet}: GA-Gerät ${ga} kommt in der Datei mehrfach vor (FA-209).`,
        );
      } else {
        sheetCodes.set(ga, parsed.value);
      }
      const current = parseCabinetNumber(controller.cabinetNumber);
      if (
        controller !== first &&
        (!current.ok ||
          current.value.firstPlant !== number.firstPlant ||
          current.value.suffix !== number.suffix ||
          current.value.buildingGroup !== number.buildingGroup)
      ) {
        blockers.push(
          `${controller.sheet}: Schaltschrank-Nr. ${controller.cabinetNumber} weicht von ${first.cabinetNumber} ab; eine Datei gehört zu einem Schaltschrank.`,
        );
      }
    }
    const iws = parseB5Iws(first.iws);

    const catalogVersionId =
      project.catalogVersionId ?? (await this.catalog.latestPublished(tx))?.id;
    const version =
      catalogVersionId === undefined
        ? undefined
        : await this.catalog.findVersion(tx, catalogVersionId);
    if (catalogVersionId === undefined || version === undefined) {
      return err({ code: "NO_CATALOG" });
    }
    // Bestand in InfraLink.
    const group = (await this.groups.list(tx)).find(
      (entry) => entry.number === number.buildingGroup,
    );
    const cabinet =
      group === undefined
        ? undefined
        : (await this.cabinets.listByGroup(tx, group.id)).find(
            (entry) => entry.firstPlant === number.firstPlant && entry.suffix === number.suffix,
          );
    if (cabinet !== undefined) {
      // FA-302: Auch der Abgleich in der Vorschau darf keine fremden Kopfdaten zeigen.
      const access = await this.projects.assignmentsFor(tx, context, [cabinet.id]);
      if (cabinetRole(context.member, access.get(cabinet.id) ?? []) === undefined) {
        return err({ code: "NOT_FOUND" });
      }
    }
    const cabinetProject =
      cabinet === undefined ? undefined : await this.projects.openProjectOf(tx, cabinet.id);
    if (cabinetProject !== undefined && cabinetProject !== projectId) {
      blockers.push(
        "Der Schaltschrank liegt in einem anderen offenen Projekt (FA-304); bitte dort importieren.",
      );
    }
    // FA-204, PR-02: Die Datei belegt die Herkunft. Das Ziel muss der tatsächlichen
    // Zuordnung beim Anlegen entsprechen, auch nach einer Korrektur seit der Vorschau.
    const codes = await this.iwsCodes.list(tx);
    const iwsRow =
      cabinet === undefined
        ? codes.find((entry) => iws && entry.letter === iws.letter && entry.number === iws.number)
        : codes.find((entry) => entry.id === cabinet.iwsCodeId);
    const targetIws = cabinet === undefined ? iws : iwsRow;
    const segment = targetIws && formatIwsSegment(targetIws);
    const content = await this.catalog.content(tx, catalogVersionId);
    const projectTemplates = await this.templates.listByProject(tx, projectId);
    const plan = planB5Import(
      controllers,
      {
        confirmedCabinet: cabinet?.numberStatus === "confirmed",
        scheme,
        templates: content.templates,
        stateTexts: content.stateTexts,
        combinations: content.combinations,
        systemParts: content.systemParts,
        apparatus: content.apparatus,
        projectTemplates: projectTemplates.map((row) => ({
          id: row.id,
          pattern: row.pattern,
          variant: row.variant,
          objects: row.objects,
        })),
      },
      targetIws && { iws: targetIws, buildingGroup: number.buildingGroup },
    );

    blockers.push(...plan.blockers);
    const issues = [...readIssues, ...plan.issues];
    if (cabinet && !iwsRow && plan.devices.length) {
      blockers.push(
        "Dem Schaltschrank fehlt der IWS-Code für die Zielnamen. Bitte zuerst am Schaltschrank zuordnen (PR-02).",
      );
    }
    const linked =
      group === undefined || iwsRow === undefined
        ? false
        : ((await this.groupIws.listWithIws(tx))
            .find((entry) => entry.id === group.id)
            ?.iwsCodes.some((entry) => entry.id === iwsRow.id) ?? false);
    if (targetIws && !linked && !canEditMasterData(context.member)) {
      blockers.push(
        "Gebäudegruppe oder IWS-Code fehlen oder sind nicht verknüpft; das darf nur der Bauherr (Stammdaten).",
      );
    }
    if (
      cabinet !== undefined &&
      cabinetProject === undefined &&
      !canManageProjects(context.member)
    ) {
      blockers.push(
        "Der Schaltschrank liegt in keinem offenen Projekt; ins Projekt aufnehmen darf ihn nur der Bauherr (FA-302).",
      );
    }
    const ownControllers =
      cabinet === undefined
        ? []
        : await this.controllers.listByCabinet(tx, cabinet.id, context.tenantId);
    const existing: Existing = {
      group,
      iws: iwsRow,
      cabinet,
      cabinetProject,
      controllers: ownControllers,
      mstp: await this.mstp.listByControllers(
        tx,
        ownControllers.map((row) => row.id),
        context.tenantId,
      ),
      plants: cabinet === undefined ? [] : await this.plants.listByCabinet(tx, cabinet.id),
      devices:
        cabinet === undefined
          ? []
          : await this.reads.devicesOfCabinet(tx, context.tenantId, cabinet.id, scheme.separator),
    };
    const cabinetLabel = `${String(number.buildingGroup).padStart(3, "0")} ${number.firstPlant}${
      number.suffix === 0 ? " 00" : `.${String(number.suffix).padStart(2, "0")}`
    }`;

    // Struktur: was angelegt wird.
    const structure: Array<StructureItem> = [
      {
        kind: "building-group",
        label: String(number.buildingGroup).padStart(3, "0"),
        exists: group !== undefined,
      },
      {
        kind: "iws-code",
        label: segment?.ok ? segment.value : first.iws,
        exists: iwsRow !== undefined,
      },
      { kind: "cabinet", label: cabinetLabel, exists: cabinet !== undefined },
    ];
    const plantCodes = new Set(plan.devices.map((entry) => entry.device.plant));
    for (const code of [...plantCodes].toSorted((a, b) => a - b)) {
      const known = existing.plants.some((plant) => plant.code === code);
      if (!known && !checkPlantInCabinet(number.firstPlant, code).ok) {
        blockers.push(
          `Anlage ${String(number.buildingGroup).padStart(3, "0")} ${code} passt nicht in den Schaltschrank (Medienanlage 6500 nur im Medienschrank).`,
        );
      }
      if (!known && !validatePlantNumber(number.buildingGroup, code, content.plantCodeRanges).ok) {
        blockers.push(
          `Anlage ${number.buildingGroup} ${code} hat keine gültige Nummer im Anlageart-Bereich (PR-08).`,
        );
      }
      // 6500 gehört zu jedem einzelnen Medienschrank und darf gruppenweit mehrfach vorkommen.
      if (!known && group !== undefined && code !== MEDIA_PLANT_CODE) {
        const elsewhere = await this.plants.findByCode(tx, group.id, code);
        if (elsewhere !== undefined) {
          blockers.push(
            `Anlage ${String(number.buildingGroup).padStart(3, "0")} ${code} liegt in einem anderen Schaltschrank; sie wird nicht verschoben (6.1).`,
          );
        }
      }
      structure.push({
        kind: "plant",
        label: `${String(number.buildingGroup).padStart(3, "0")} ${code}`,
        exists: known,
      });
    }
    const controllerReports: Array<B5ImportReport["controllers"][number]> = [];
    const newInstances = new Set<number>();
    const byName = new Map(existing.devices.map((device) => [device.name, device]));
    // Bei fehlendem Anlagecode oder korrigiertem IWS-Code belegt nur der komplette
    // Satz der Zielnamen die Zuordnung. Ein abweichender Quellname bleibt schreibgeschützt.
    const matches = new Map<B5PlannedDevice, ExistingDevice>();
    for (const entry of plan.devices) {
      const name = entry.device.name;
      const own = byName.get(name);
      if (own) {
        matches.set(entry, own);
        continue;
      }
      if (
        entry.nameCollision ||
        !entry.objectNames.length ||
        entry.objectNames.length !== entry.device.objects.length
      ) {
        continue;
      }
      const candidate = byName.get(entry.targetDeviceName);
      const names = new Set(entry.objectNames.map((o) => o.target));
      if (
        candidate &&
        names.size === entry.objectNames.length &&
        names.size === candidate.objects.length &&
        candidate.objects.every((o) => names.has(o.objectName))
      ) {
        matches.set(entry, candidate);
      }
    }
    // PR-01 · Nur zum selbst zugeordneten Gerät darf derselbe Zielname schon gehören.
    const owners = await this.reads.objectOwners(
      tx,
      context.tenantId,
      plan.devices.flatMap((entry) => entry.objectNames.map((object) => object.target)),
    );
    const nameCollisions = new Set(plan.devices.filter((entry) => entry.nameCollision));
    for (const entry of plan.devices) {
      const own = matches.get(entry);
      for (const { target, row } of entry.objectNames) {
        const owner = owners.get(target);
        if (owner !== undefined && owner !== own?.id) {
          nameCollisions.add(entry);
          issues.push({
            sheet: entry.sheet,
            row,
            severity: "error",
            message: `Zielname ${target} ist im Mandanten schon vergeben. Feldgerät wird übersprungen (PR-01).`,
          });
        }
      }
    }
    const usedLetters = await this.controllers.occupiedDeviceLetters(tx, context.tenantId, {
      id: cabinet?.id,
      buildingGroupId: group?.id ?? null,
      iwsCodeId: iwsRow?.id ?? null,
      firstPlant: number.firstPlant,
    });
    const { values: vlans, blockers: vlanBlockers } = b5ControllerVlans(
      controllers,
      new Map(existing.controllers.map((row) => [row.letter, row.vlan])),
    );
    blockers.push(...vlanBlockers);
    const additions = new Map<string, ControllerRow>();
    for (const controller of controllers) {
      const code = sheetCodes.get(controller.gaDevice);
      if (!code) {
        continue;
      }
      const { controller: letter, bus } = code;
      const parent = controllerGaDevice(letter);
      const own = existing.controllers.find((entry) => entry.letter === letter);
      const value = vlans.get(letter);
      const vlanDiff: Array<HeaderDifference> =
        own && value !== undefined && value !== own.vlan
          ? [
              {
                key: parent + "|vlan",
                field: "vlan",
                file: value,
                infralink: text(own.vlan),
                selectable: true,
              },
            ]
          : [];
      const ownMstp = bus && own ? matchingBus(existing.mstp, own.id, bus) : undefined;
      const changes =
        (bus !== undefined && !ownMstp) ||
        plan.devices.some((entry) => entry.gaDevice === controller.gaDevice && !matches.has(entry));
      if (own && changes && !additions.has(parent)) {
        additions.set(parent, own);
        if (own.status !== "draft") {
          blockers.push(
            `${controller.sheet}: Controller ${parent} ist nicht mehr im Entwurf und nimmt keine neuen Geräte oder Anlagen auf (6.2).`,
          );
        }
      }
      if (bus) {
        structure.push({ kind: "mstp", label: controller.gaDevice, exists: ownMstp !== undefined });
        const location =
          controllers.find((entry) => entry.gaDevice === parent)?.location ?? own?.location;
        if (controller.location !== "" && controller.location !== location) {
          issues.push({
            sheet: controller.sheet,
            row: 7,
            severity: "warning",
            message: `C7 des MS/TP-Blatts enthält «${controller.location}». Für den SPS-Einbauort gilt der Kopf von ${parent}. Der Buswert wird nicht übernommen (FA-209).`,
          });
        }
        if (!sheetCodes.has(parent)) {
          if (!own) {
            blockers.push(
              `${controller.sheet}: Controller ${parent} fehlt in InfraLink und in der Datei; das MS/TP-Gerät braucht ihn.`,
            );
          } else if (!controllerReports.some((entry) => entry.gaDevice === parent)) {
            // Auch ein einzelnes Busblatt muss die SPS-Version an die Übernahme binden.
            controllerReports.push({
              gaDevice: parent,
              exists: true,
              version: own.version,
              differences: vlanDiff,
            });
          }
        }
        continue;
      }
      structure.push({ kind: "controller", label: controller.gaDevice, exists: own !== undefined });
      if (own === undefined) {
        if (usedLetters.has(letter)) {
          blockers.push(
            `${controller.sheet}: Device Name der SPS ${parent} ist im Mandanten schon vergeben. IWS-Zuordnung und GA-Kennung prüfen (PR-01).`,
          );
        }
        const instance = controller.deviceInstance;
        if (instance === undefined) {
          blockers.push(
            `${controller.sheet}: Device Instance fehlt; der Controller lässt sich nicht anlegen.`,
          );
        } else if (
          !isValidDeviceInstance(instance) ||
          newInstances.has(instance) ||
          (await this.controllers.instanceTaken(tx, instance, context.tenantId))
        ) {
          blockers.push(
            `${controller.sheet}: Device Instance ${instance} ist ungültig oder vergeben (PR-09).`,
          );
        }
        if (instance !== undefined) {
          newInstances.add(instance);
        }
        for (const [field, label] of [
          ["ipAddress", "IP-Adresse"],
          ["subnetMask", "Subnetzmaske"],
          ["gateway", "Gateway"],
        ] as const) {
          const value = controller[field].trim();
          if (value !== "" && !normalizeNetworkField(field, value).ok) {
            blockers.push(`${controller.sheet}: ${label} «${value}» ist ungültig (PR-10).`);
          }
        }
      }
      const differences: Array<HeaderDifference> =
        own === undefined
          ? []
          : (
              [
                ["description", controller.description, own.description],
                ["location", controller.location, own.location],
                ["ipAddress", withoutLeadingZeros(controller.ipAddress), own.ipAddress],
                ["subnetMask", withoutLeadingZeros(controller.subnetMask), own.subnetMask],
                ["gateway", withoutLeadingZeros(controller.gateway), own.gateway],
                ["deviceInstance", text(controller.deviceInstance), text(own.deviceInstance)],
              ] as const
            ).flatMap(([field, file, infralink]) =>
              file === infralink
                ? []
                : [
                    {
                      key: `${controller.gaDevice}|${field}`,
                      field,
                      file,
                      infralink,
                      selectable: file !== "",
                    },
                  ],
            );
      controllerReports.push({
        gaDevice: controller.gaDevice,
        exists: own !== undefined,
        version: own?.version,
        differences: [...differences, ...vlanDiff],
      });
    }
    // FA-210 · Das Kürzel gilt je Anlage, auch über mehrere SPS- und Busblätter hinweg.
    const knownRooms = new Set<string>();
    for (const plant of existing.plants) {
      if (!plantCodes.has(plant.code)) {
        continue;
      }
      for (const room of await this.rooms.listByPlant(tx, plant.id)) {
        knownRooms.add(`${plant.code} ${formatRoomCode(room.kind, room.index)}`);
      }
    }
    const roomProposals: Array<B5ImportReport["roomProposals"][number]> = [];
    for (const proposal of b5RoomProposals(plan.devices.map(({ device }) => device))) {
      const exists = knownRooms.has(proposal.key);
      structure.push({ kind: "room", label: proposal.key, exists });
      if (!exists) {
        roomProposals.push(proposal);
      }
    }

    // Feldgeräte: neu, gleich, abweichend, nur in InfraLink.
    const variantLabels = new Map(plan.variants.map((variant) => [variant.key, variant]));
    const holders = await this.locks.holdersOf(
      tx,
      existing.devices.map((device) => device.id),
    );
    const lockedBy = (id: string): string | undefined => {
      const holder = holders.get(id);
      return holder === undefined || holder.userId === context.userId ? undefined : holder.name;
    };
    const seen = new Set<string>();
    const nameCount = new Map<string, number>();
    for (const entry of plan.devices) {
      nameCount.set(
        entry.device.name,
        (nameCount.get(entry.device.name) ?? 0) + 1 + (entry.device.additionalHeaders?.length ?? 0),
      );
    }
    // Abgleich nur, wenn die Datei das Gerät eindeutig beschreibt: kein doppelter Gerätename, jedes Objekt
    // einmal und unter dem richtigen Gerät (sonst ist offen, welcher Wert gemeint ist).
    const ambiguity = (device: B5PlannedDevice["device"]): string | undefined => {
      if ((nameCount.get(device.name) ?? 0) > 1) {
        return "Feldgerät steht mehrfach in der Datei";
      }
      const names = device.objects.map((object) => object.objectName);
      if (new Set(names).size !== names.length) {
        return "Objektname doppelt in der Datei";
      }
      return names.some((name) => !name.startsWith(device.name + scheme.separator))
        ? "Objekt eines anderen Feldgeräts in der Datei"
        : undefined;
    };
    const reference = b2ReferenceLookup(content.stateTexts);
    const deviceReports: Array<DeviceReport> = plan.devices.map((entry) => {
      const own = matches.get(entry);
      seen.add(own?.name ?? entry.device.name);
      const template =
        entry.template.kind === "catalog"
          ? entry.template.pattern
          : (variantLabels.get(entry.template.key)?.pattern ?? "") + " · Variante";
      const differences: Array<FieldDifference> = entry.objectNames.flatMap(({ source, target }) =>
        source === target
          ? []
          : [
              {
                key: nameChangeKey(source, target),
                field: "objectName",
                file: source,
                infralink: target,
                selectable: false,
              },
            ],
      );
      if (own === undefined) {
        const note = nameCollisions.has(entry) ? COLLISION : undefined;
        return {
          name: entry.device.name,
          gaDevice: entry.gaDevice,
          status: "new",
          template,
          version: undefined,
          lockedBy: undefined,
          note,
          differences,
        };
      }
      if (own.name !== entry.device.name) {
        differences.push({
          key: nameChangeKey(entry.device.name, own.name),
          field: "deviceName",
          file: entry.device.name,
          infralink: own.name,
          selectable: false,
        });
      }
      const labels = {
        systemPartText: own.systemPartText ?? designationName(content.systemParts, own.systemPart),
        apparatusText: own.apparatusText ?? designationName(content.apparatus, own.apparatus),
      };
      const objects = new Map(
        own.objects.map((object) => [object.objectName, toBacnetObject(object)]),
      );
      const resolvedNames =
        own.name === entry.device.name
          ? undefined
          : new Map(entry.objectNames.map(({ row, target }) => [row, target]));
      const fileNames = new Set<string>();
      for (const object of entry.device.objects) {
        const name = resolvedNames?.get(object.row) ?? object.objectName;
        fileNames.add(name);
        const match = objects.get(name);
        if (match === undefined) {
          differences.push({
            key: `${object.objectName}|object`,
            field: "object",
            file: object.objectName,
            infralink: "",
            selectable: true,
          });
        } else {
          differences.push(
            ...objectDifferences(
              object,
              match,
              designationColumns(object, entry.device),
              designationColumns(match, labels),
              reference,
            ),
          );
        }
      }
      for (const object of own.objects) {
        if (!fileNames.has(object.objectName)) {
          differences.push({
            key: `${object.objectName}|object`,
            field: "object",
            file: "",
            infralink: object.objectName,
            selectable: false,
          });
        }
      }
      const note =
        differences.length === 0
          ? undefined
          : own.name !== entry.device.name
            ? entry.device.name.includes(scheme.separator.repeat(2))
              ? "Anlagecode fehlt. Zuordnung über die Objektnamen, kein Abgleich."
              : "Quellname weicht ab. Zuordnung über die Zielnamen, kein Abgleich."
            : (ambiguity(entry.device) ??
              (nameCollisions.has(entry)
                ? COLLISION
                : differences.some((item) => item.field === "objectName")
                  ? "Objektname weicht vom Zielnamen ab"
                  : undefined));
      return {
        name: entry.device.name,
        gaDevice: entry.gaDevice,
        status: differences.length === 0 ? "same" : "different",
        template,
        version: own.version,
        lockedBy: lockedBy(own.id),
        note,
        differences:
          note === undefined
            ? differences
            : differences.map((difference) => ({ ...difference, selectable: false })),
      };
    });
    for (const device of existing.devices) {
      if (!seen.has(device.name)) {
        deviceReports.push({
          name: device.name,
          gaDevice: "",
          status: "only-infralink",
          template: "",
          version: device.version,
          lockedBy: undefined,
          note: undefined,
          differences: [],
        });
      }
    }
    const report: Omit<B5ImportReport, "applied"> = {
      checksum,
      b4: plan.b4,
      catalogVersion: { id: version.id, label: version.label },
      cabinet: cabinetLabel,
      structure,
      roomProposals,
      controllers: controllerReports,
      devices: deviceReports,
      variants: plan.variants.map((variant) => ({
        label:
          variant.existingId === undefined
            ? `${variant.pattern} · neue Variante`
            : projectTemplateLabel(
                variant.pattern,
                projectTemplates.find((row) => row.id === variant.existingId)?.variant ?? 2,
              ),
        pattern: variant.pattern,
        exists: variant.existingId !== undefined,
        newApparatus: variant.base === undefined,
        deviceCount: variant.devices.length,
        objectCount: variant.objects.length,
      })),
      issues,
      blockers,
      objectCount: controllers.reduce(
        (sum, controller) =>
          sum + controller.devices.reduce((count, device) => count + device.objects.length, 0),
        0,
      ),
    };
    return ok({
      project,
      additions,
      sheetCodes,
      vlans,
      controllers,
      number,
      catalogVersionId,
      plan,
      nameCollisions,
      existing,
      report,
    });
  }

  /**
   * Neues anlegen; vorhandene Feldgeräte bleiben in diesem Schritt unverändert (ADR 0007). Scheitert Struktur
   * oder eine Projektvorlage, rollt die Transaktion alles zurück. Live-Aktualisierung als ein Ereignis.
   */
  private async apply(
    tx: TenantTx,
    context: TenantContext,
    analysis: Analysis,
    choices: B5Choices,
    sheets: InputSheets,
  ): Promise<Result<NonNullable<B5ImportReport["applied"]>, B5ImportFailure>> {
    const result = await withCollapsedEvents(tx, ["project"], () =>
      this.applyRecords(tx, context, analysis, choices, sheets),
    );
    if (!result.ok) {
      return result;
    }
    await recordChange(tx, {
      ...actorOf(context),
      projectId: analysis.project.id,
      visibility: { kind: "project", id: analysis.project.id },
      entity: "b5_import",
      operation: "bulk-update",
      scope: { projectId: analysis.project.id, controlCabinetId: result.value.cabinetId },
      oldValues: undefined,
      newValues: {
        cabinet: analysis.report.cabinet,
        devices: result.value.applied.devices,
        objects: result.value.applied.objects,
        variants: result.value.applied.variants,
        structure: result.value.applied.structure,
        updated: result.value.applied.updated,
      },
    });
    return ok(result.value.applied);
  }

  private async applyRecords(
    tx: TenantTx,
    context: TenantContext,
    analysis: Analysis,
    choices: B5Choices,
    sheets: InputSheets,
  ): Promise<
    Result<
      { readonly cabinetId: string; readonly applied: NonNullable<B5ImportReport["applied"]> },
      B5ImportFailure
    >
  > {
    const actor = actorOf(context);
    const { controllers, number, plan, existing, project, sheetCodes } = analysis;
    const proposals = new Map(analysis.report.roomProposals.map((item) => [item.key, item.number]));
    for (const [key, selected] of Object.entries(choices.confirmedRooms ?? {})) {
      if (proposals.get(key) !== selected) {
        return failed(
          `Raumnummer für ${key} stimmt nicht mehr mit der Vorschau überein. Datei erneut prüfen.`,
        );
      }
    }
    const skipped: Array<Skipped> = [];
    let structureCount = 0;
    const [first] = controllers;
    const iws = first === undefined ? undefined : parseB5Iws(first.iws);

    let group = existing.group;
    if (group === undefined) {
      const created = await this.groups.create(tx, actor, {
        number: number.buildingGroup,
        name: `Gebäudegruppe ${String(number.buildingGroup).padStart(3, "0")}`,
      });
      if (!created.ok) {
        return failed(`Gebäudegruppe: ${created.error.code}`);
      }
      group = created.value;
      structureCount += 1;
    }
    let iwsRow = existing.iws;
    if (iwsRow) {
      const locked = await this.iwsCodes.forAssignment(tx, actor.tenantId, iwsRow.id);
      if (!locked || locked.version !== iwsRow.version) {
        return failed("IWS-Code wurde inzwischen geändert. Datei erneut prüfen.");
      }
    }
    if (!existing.cabinet && iwsRow === undefined && iws !== undefined) {
      const created = await this.iwsCodes.create(tx, actor, iws);
      if (!created.ok) {
        return failed(`IWS-Code: ${created.error.code}`);
      }
      iwsRow = created.value;
      structureCount += 1;
    }
    if (iwsRow !== undefined) {
      const groupId = group.id;
      const linked = (await this.groupIws.listWithIws(tx)).find((entry) => entry.id === groupId);
      const ids = new Set(linked?.iwsCodes.map((entry) => entry.id) ?? []);
      if (!ids.has(iwsRow.id)) {
        const set = await this.groupIws.setIwsCodes(
          tx,
          actor,
          group,
          [...ids, iwsRow.id],
          existing.group ? "advance-version" : "reuse-version",
        );
        if (!set.ok) {
          return failed(`IWS-Code verknüpfen: ${set.error.code}`);
        }
      }
    }
    const parentIds = [...analysis.additions.values()].map((parent) => parent.id);
    const plantCodes = [...new Set(plan.devices.map((entry) => entry.device.plant))];
    const plantsByCode = new Map(existing.plants.map((plant) => [plant.code, plant]));
    let cabinet = existing.cabinet;
    if (cabinet === undefined) {
      const created = await this.cabinets.create(tx, actor, {
        buildingGroupId: group.id,
        firstPlant: number.firstPlant,
        suffix: number.suffix,
        numberStatus: "provisional",
        name:
          controllers.find((entry) => sheetCodes.get(entry.gaDevice)?.bus === undefined)
            ?.description ?? "",
        roomNumber: null,
        iwsCodeId: iwsRow?.id ?? null,
        remark: null,
      });
      if (!created.ok) {
        return failed(`Schaltschrank ${analysis.report.cabinet}: ${created.error.code}`);
      }
      cabinet = created.value;
      structureCount += 1;
    } else {
      // FA-208, FA-708: dieselbe Sperrreihenfolge wie bei der manuellen Zuordnung.
      const current = await this.cabinets.find(tx, cabinet.id, context.tenantId, "update");
      if (
        !current ||
        current.version !== cabinet.version ||
        (await this.projects.openProjectOf(tx, cabinet.id)) !== existing.cabinetProject
      ) {
        return failed(
          "Schaltschrank oder Projektzuordnung wurde inzwischen geändert. Datei erneut prüfen.",
        );
      }
      const states = await this.controllers.statesForCabinets(
        tx,
        actor.tenantId,
        [cabinet.id],
        "update",
        parentIds,
      );
      const lockedById = new Map(states.map((row) => [row.id, row]));
      for (const [ga, parent] of analysis.additions) {
        const locked = lockedById.get(parent.id);
        const expected = choices.versions.controllers[ga];
        if (expected === undefined) {
          return failed(`Die Vorschauversion für Controller ${ga} fehlt. Datei erneut prüfen.`);
        }
        if (
          !locked ||
          locked.status !== "draft" ||
          locked.version !== parent.version ||
          locked.version !== expected
        ) {
          return failed(`Controller ${ga} wurde seit der Vorschau geändert. Datei erneut prüfen.`);
        }
      }
      // Eine geänderte Anlagenummer erhöht die SPS-Version nicht. Keine alten
      // Anlagen-IDs mit einem inzwischen abweichenden Zielnamen weiterverwenden.
      const currentPlants = await this.plants.assignmentsForImport(
        tx,
        actor.tenantId,
        cabinet.id,
        plantCodes,
      );
      if (plantCodes.some((code) => currentPlants.get(code) !== plantsByCode.get(code)?.id)) {
        return failed("Die Anlagenzuordnung wurde inzwischen geändert. Datei erneut prüfen.");
      }
    }
    if (existing.cabinetProject === undefined) {
      const added = await this.projects.addCabinet(tx, actor, project, cabinet.id);
      if (!added.ok) {
        return failed(`Schaltschrank ins Projekt: ${added.error.code}`);
      }
    }

    // Anlagen.
    const names = new Map<number, string>();
    for (const controller of controllers) {
      for (const [code, name] of controller.plantNames) {
        names.set(code, name);
      }
    }
    for (const code of plantCodes) {
      if (plantsByCode.has(code)) {
        continue;
      }
      const created = await this.plants.create(tx, actor, {
        buildingGroupId: group.id,
        controlCabinetId: cabinet.id,
        code,
        numberStatus: "provisional",
        name: names.get(code) ?? "",
        roomNumber: null,
        remark: null,
      });
      if (!created.ok) {
        return failed(`Anlage ${code}: ${created.error.code}`);
      }
      plantsByCode.set(code, created.value);
      structureCount += 1;
    }

    // Controller zuerst, dann MS/TP-Geräte: ein MS/TP-Blatt kann vor seinem Controller stehen.
    const controllerRows = new Map(existing.controllers.map((row) => [row.letter, row]));
    for (const controller of controllers) {
      const code = sheetCodes.get(controller.gaDevice);
      if (!code || code.bus || controllerRows.has(code.controller)) {
        continue;
      }
      const letter = code.controller;
      const created = await this.controllers.create(tx, actor, {
        controlCabinetId: cabinet.id,
        letter,
        deviceInstance: controller.deviceInstance ?? 0,
        description: controller.description.trim(),
        location: controller.location.trim(),
        ipAddress: withoutLeadingZeros(controller.ipAddress).trim(),
        subnetMask: withoutLeadingZeros(controller.subnetMask).trim(),
        gateway: withoutLeadingZeros(controller.gateway).trim(),
        vlan: analysis.vlans.get(letter) ?? null,
      });
      if (!created.ok) {
        if (
          created.error.code === "DUPLICATE" &&
          created.error.constraint === "sps_controller_device_name_uq"
        ) {
          return failed("Device Name inzwischen vergeben. Datei erneut prüfen (PR-01).");
        }
        return failed(`Controller ${controller.gaDevice}: ${created.error.code}`);
      }
      controllerRows.set(letter, created.value);
      structureCount += 1;
    }
    // Abgleich der Kopfdaten vorhandener Controller, bevor Anlagen verknüpft werden (Version wie in der Vorschau).
    const controllerMerge = await this.mergeControllers(tx, context, analysis, choices);
    for (const row of controllerMerge.controllers) {
      controllerRows.set(row.letter, row);
    }
    skipped.push(...controllerMerge.skipped);
    const controllerOf = (ga: string) => {
      const code = sheetCodes.get(ga);
      return code && controllerRows.get(code.controller);
    };
    const mstpIds = new Map<string, string>();
    for (const controller of controllers) {
      const row = controllerOf(controller.gaDevice);
      const bus = sheetCodes.get(controller.gaDevice)?.bus;
      if (!row || !bus) {
        continue;
      }
      const own = matchingBus(existing.mstp, row.id, bus);
      if (own !== undefined) {
        mstpIds.set(controller.gaDevice, own.id);
        continue;
      }
      const created = await this.mstp.create(tx, actor, {
        controllerId: row.id,
        ...bus,
        name: controller.description,
      });
      if (!created.ok) {
        return failed(`MS/TP-Gerät ${controller.gaDevice}: ${created.error.code}`);
      }
      mstpIds.set(controller.gaDevice, created.value.id);
      structureCount += 1;
    }

    // Neue Feldgeräte: nur sie verknüpfen Anlagen und legen Räume an (ADR 0007, erster Schritt).
    const fresh = plan.devices.filter((entry, index) => {
      if (analysis.report.devices[index]?.status !== "new") {
        return false;
      }
      if (choices.versions.devices[entry.device.name] !== undefined) {
        skipped.push({
          gaDevice: entry.gaDevice,
          name: entry.device.name,
          reason: "seit der Vorschau geändert",
        });
        return false;
      }
      if (analysis.nameCollisions.has(entry)) {
        skipped.push({ gaDevice: entry.gaDevice, name: entry.device.name, reason: COLLISION });
        return false;
      }
      // Eine Grundwahl bestätigt keine Namensänderung. Die Einzelwahl bindet Quelle und Ziel.
      const pending = entry.objectNames.some(
        ({ source, target }) =>
          source !== target && choices.fields[nameChangeKey(source, target)] !== "infralink",
      );
      if (pending) {
        skipped.push({
          gaDevice: entry.gaDevice,
          name: entry.device.name,
          reason: "Abweichende Objektnamen nicht bestätigt",
        });
        return false;
      }
      return true;
    });
    // Die betroffenen SPS sind bereits gesperrt. Auch nach einem Kopfabgleich
    // gelten die soeben geschriebenen Versionen. Alle Zuordnungen gemeinsam lesen.
    const currentPlants = await this.controllers.plantIds(tx, parentIds, actor.tenantId);
    for (const row of controllerRows.values()) {
      const used = fresh
        .filter((entry) => sheetCodes.get(entry.gaDevice)?.controller === row.letter)
        .flatMap((entry) => {
          const plant = plantsByCode.get(entry.device.plant);
          return plant === undefined ? [] : [plant.id];
        });
      if (used.length === 0) {
        continue;
      }
      const initial = !existing.controllers.some((entry) => entry.id === row.id);
      const current = currentPlants.get(row.id) ?? [];
      const next = new Set([...current, ...used]);
      if (next.size > current.length) {
        const set = await this.controllers.setPlants(
          tx,
          actor,
          row,
          [...next],
          initial ? "initial" : "update",
          current,
        );
        if (!set.ok) {
          return failed(`Anlagen von Controller ${row.letter}: ${set.error.code}`);
        }
      }
    }
    // Nur einzeln bestätigte Nummern für neue Räume. Gerätetexte bleiben am Gerät.
    const roomsByPlant = new Map<string, Set<string>>();
    for (const entry of fresh) {
      const plant = plantsByCode.get(entry.device.plant);
      if (plant === undefined || !isRoomOrZone(entry.device.systemPart)) {
        continue;
      }
      let present = roomsByPlant.get(plant.id);
      if (present === undefined) {
        present = new Set(
          (await this.rooms.listByPlant(tx, plant.id)).map((room) =>
            formatRoomCode(room.kind, room.index),
          ),
        );
        roomsByPlant.set(plant.id, present);
      }
      const code = entry.device.systemPart;
      const key = `${entry.device.plant} ${code}`;
      if (present.has(code)) {
        continue;
      }
      const confirmed = choices.confirmedRooms?.[key];
      const created = await this.rooms.create(tx, actor, {
        plantId: plant.id,
        kind: code.charAt(0) === "Z" ? "Z" : "R",
        index: Number(code.slice(1)),
        roomNumber: confirmed ?? "",
        numberConfirmed: confirmed !== undefined,
        name: "",
      });
      if (!created.ok) {
        return failed(`Raum ${entry.device.plant} ${code}: ${created.error.code}`);
      }
      present.add(code);
      structureCount += 1;
    }

    // Varianten als Projektvorlagen, neue Apparate mit B4-Antrag (FA-409 bis FA-411).
    const variantIds = new Map<string, string>();
    let variantCount = 0;
    // Nur Varianten, die ein neues Gerät braucht; vorhandene Geräte gleicht erst der zweite Schritt ab.
    const needed = new Set(
      fresh.flatMap((entry) => (entry.template.kind === "variant" ? [entry.template.key] : [])),
    );
    for (const variant of plan.variants.filter((entry) => needed.has(entry.key))) {
      if (variant.existingId !== undefined) {
        variantIds.set(variant.key, variant.existingId);
        continue;
      }
      const created = await this.createVariant(
        tx,
        actor,
        project.id,
        analysis.catalogVersionId,
        variant,
      );
      if (!created.ok) {
        return failed(`Projektvorlage ${variant.pattern}: ${created.error}`);
      }
      variantIds.set(variant.key, created.value);
      variantCount += 1;
    }

    // Feldgeräte. Fehler aus der Datei (doppelter Name, Regeln) melden; Rechte und Bestand rollen zurück.
    let deviceCount = 0;
    let objectCount = 0;
    const createDevice = this.devices.beginDeviceImport(tx, context);
    for (const entry of fresh) {
      const controller = controllerOf(entry.gaDevice);
      const plant = plantsByCode.get(entry.device.plant);
      const projectTemplateId =
        entry.template.kind === "variant" ? variantIds.get(entry.template.key) : undefined;
      if (
        controller === undefined ||
        plant === undefined ||
        (entry.template.kind === "variant" && projectTemplateId === undefined)
      ) {
        return failed(`${entry.device.name}: Controller, Anlage oder Projektvorlage fehlt`);
      }
      const isMstp = sheetCodes.get(entry.gaDevice)?.bus !== undefined;
      const mstpDeviceId = isMstp ? mstpIds.get(entry.gaDevice) : null;
      if (mstpDeviceId === undefined) {
        return failed(`${entry.device.name}: MS/TP-Gerät ${entry.gaDevice} fehlt`);
      }
      const created = await this.importDevice(createDevice, entry, {
        controller,
        mstpDeviceId,
        plant,
        projectTemplateId,
      });
      if (created.ok) {
        deviceCount += 1;
        objectCount += entry.device.objects.length;
      } else if (created.error.fatal) {
        return failed(`${entry.device.name}: ${created.error.reason}`);
      } else {
        skipped.push({
          gaDevice: entry.gaDevice,
          name: entry.device.name,
          reason: created.error.reason,
        });
      }
    }
    const deviceMerge = await this.mergeDevices(tx, context, analysis, choices);
    skipped.push(...deviceMerge.skipped);
    // Die Referenz gilt für den Erstimport, nie für einen selektiven Abgleich (ADR 0008).
    const incomplete = new Set(skipped.map((entry) => entry.gaDevice));
    const initial = controllers.filter(({ gaDevice }) => {
      const id = controllerOf(gaDevice)?.id;
      const mstpId = mstpIds.get(gaDevice) ?? null;
      return (
        id &&
        !incomplete.has(gaDevice) &&
        !existing.devices.some(
          (device) => device.controllerId === id && device.mstpDeviceId === mstpId,
        )
      );
    });
    if (initial.length) {
      const exported = await this.devices.cabinetExport(tx, context, cabinet.id);
      if (!exported.ok) {
        return failed("Die B5-Herkunft konnte nicht zugeordnet werden.");
      }
      const states = readStateTexts(
        sheets.find((s) => s.name === CATALOG_SHEET_NAMES.stateTexts)?.rows ?? [],
        [],
      );
      const equipment = sheets.find((s) => s.name === CATALOG_SHEET_NAMES.designations)?.rows ?? [];
      for (const sheet of initial) {
        const controllerId = controllerOf(sheet.gaDevice)?.id;
        const live = exported.value.sheets.find((entry) => entry.gaDevice === sheet.gaDevice);
        const input = sheets.find((entry) => entry.name === sheet.sheet);
        if (!controllerId || !live || !input) {
          continue;
        }
        const targets = new Map<number, string>();
        for (const device of plan.devices) {
          if (device.gaDevice !== sheet.gaDevice) {
            continue;
          }
          targets.set(device.device.row, device.targetDeviceName);
          for (const object of device.objectNames) {
            targets.set(object.row, object.target);
          }
        }
        await this.reads.saveReference(tx, {
          tenantId: context.tenantId,
          controllerId,
          gaDevice: live.gaDevice,
          source: captureB5Reference(
            input.rows,
            b5ControllerRows(live),
            targets,
            states.ok ? states.value : [],
            equipment,
            input.sourceRow,
          ),
        });
      }
    }
    return ok({
      cabinetId: cabinet.id,
      applied: {
        devices: deviceCount,
        objects: objectCount,
        variants: variantCount,
        structure: structureCount,
        updated: controllerMerge.updated + deviceMerge.updated,
        skipped: skipped.map(({ name, reason }) => ({ name, reason })),
      },
    });
  }

  /** Gewählte Kopfdaten aus der Datei in vorhandene Controller übernehmen (6.2, ADR 0007). */
  private async mergeControllers(
    tx: TenantTx,
    context: TenantContext,
    analysis: Analysis,
    choices: B5Choices,
  ): Promise<MergeOutcome & { readonly controllers: ReadonlyArray<ControllerRow> }> {
    const skipped: Array<Skipped> = [];
    const controllers: Array<ControllerRow> = [];
    for (const report of analysis.report.controllers) {
      const chosen = report.differences.filter(
        (difference) => difference.selectable && choiceOf(choices, difference.key) === "file",
      );
      const own = analysis.existing.controllers.find(
        (row) => controllerGaDevice(row.letter) === report.gaDevice,
      );
      if (chosen.length === 0 || own === undefined) {
        continue;
      }
      const version = choices.versions.controllers[report.gaDevice];
      if (version === undefined) {
        // Ohne Version aus der Vorschau war der Datensatz nicht zur Wahl (z. B. gesperrt): nichts ändern.
        continue;
      }
      if (version !== own.version) {
        skipped.push({
          gaDevice: report.gaDevice,
          name: report.gaDevice,
          reason: "seit der Vorschau geändert",
        });
        continue;
      }
      // Nur die serverseitig verglichenen Kopfwerte verwenden. Ein Busblatt kann
      // eine VLAN-ID liefern, aber seine Bezeichnung gehört nie zum SPS-Kopf.
      const fields = new Map(chosen.map(({ field, file }) => [field, file]));
      const instance = fields.get("deviceInstance");
      const merged = await inSavepoint(tx, (savepoint) =>
        this.structureService.updateControllerIn(savepoint, context, own.id, own.version, {
          description: fields.get("description") ?? own.description,
          location: fields.get("location") ?? own.location,
          ipAddress: fields.get("ipAddress") ?? own.ipAddress,
          subnetMask: fields.get("subnetMask") ?? own.subnetMask,
          gateway: fields.get("gateway") ?? own.gateway,
          vlan: fields.get("vlan") ?? own.vlan,
          deviceInstance: instance === undefined ? own.deviceInstance : Number(instance),
        }),
      );
      if (merged.ok) {
        controllers.push(merged.value.controller);
      } else {
        skipped.push({
          gaDevice: report.gaDevice,
          name: report.gaDevice,
          reason: `Kopfdaten: ${headerFailure(merged.error)}`,
        });
      }
    }
    return { updated: controllers.length, skipped, controllers };
  }

  /**
   * Gewählte Felder aus der Datei in vorhandene Feldgeräte übernehmen (6.2, ADR 0007). Gesperrte, seit der
   * Vorschau geänderte oder unzulässige Geräte bleiben unverändert und stehen unter «Nicht übernommen».
   */
  private async mergeDevices(
    tx: TenantTx,
    context: TenantContext,
    analysis: Analysis,
    choices: B5Choices,
  ): Promise<MergeOutcome> {
    const skipped: Array<Skipped> = [];
    let updated = 0;
    const owns = new Map(analysis.existing.devices.map((device) => [device.name, device]));
    for (const [index, report] of analysis.report.devices.entries()) {
      const entry = analysis.plan.devices[index];
      if (report.status !== "different" || entry?.device.name !== report.name) {
        continue;
      }
      const version = choices.versions.devices[report.name];
      if (version === undefined) {
        // Ohne Version aus der Vorschau war das Gerät nicht zur Wahl (z. B. gesperrt): nichts ändern.
        continue;
      }
      // Nach einer IWS-Korrektur kann der Abgleich nur noch lesbar sein.
      // Erst die ursprüngliche Auswahl und die Version prüfen, dann die Schreibfreigabe.
      const requested = report.differences.filter(
        (difference) =>
          (difference.selectable ||
            isB5MergeField(difference.field) ||
            difference.field === "object") &&
          choiceOf(choices, difference.key) === "file",
      );
      if (!requested.length) {
        continue;
      }
      if (version !== report.version) {
        skipped.push({
          gaDevice: report.gaDevice,
          name: report.name,
          reason: "seit der Vorschau geändert",
        });
        continue;
      }
      const chosen = requested.filter((difference) => difference.selectable);
      const own = owns.get(report.name);
      if (chosen.length === 0 || !own) {
        continue;
      }
      if (report.lockedBy !== undefined) {
        skipped.push({
          gaDevice: report.gaDevice,
          name: report.name,
          reason: `wird bearbeitet von ${report.lockedBy} (FA-706)`,
        });
        continue;
      }
      const fileObjects = new Map(
        entry.device.objects.map((object) => [object.objectName, object]),
      );
      const textIndividual = own.textIndividual ?? "";
      const values: Record<string, ObjectValues> = {};
      const added: Array<CustomObjectValues> = [];
      for (const difference of chosen) {
        const objectName = b5DifferenceRecord(difference.key);
        const object = fileObjects.get(objectName);
        if (object === undefined) {
          continue;
        }
        if (difference.field === "object") {
          added.push(b5CustomObject(object, textIndividual));
        } else if (isB5MergeField(difference.field)) {
          const address = objectAddress(object.type, object.address);
          values[address] = {
            ...values[address],
            ...b5FileValue(object, difference.field, textIndividual),
          };
        }
      }
      const merged = await inSavepoint(tx, (savepoint) =>
        this.devices.importMerge(savepoint, context, own.id, version, values, added),
      );
      if (merged.ok) {
        updated += 1;
      } else {
        skipped.push({
          gaDevice: report.gaDevice,
          name: report.name,
          reason: mergeFailure(merged.error),
        });
      }
    }
    return { updated, skipped };
  }

  private async createVariant(
    tx: TenantTx,
    actor: Actor,
    projectId: string,
    catalogVersionId: string,
    variant: B5PlannedVariant,
  ): Promise<Result<string, string>> {
    let requestId: string | null = null;
    if (variant.b4Request !== undefined) {
      const open = await this.requests.openFor(tx, variant.b4Request);
      if (open === undefined) {
        const created = await this.requests.create(tx, actor, {
          ...variant.b4Request,
          reason: "Apparat aus dem B5-Import ohne Vorlage im Katalog (FA-411)",
          fieldDeviceId: null,
        });
        if (!created.ok) {
          return err(`B4-Antrag: ${created.error.code}`);
        }
        requestId = created.value.id;
      } else {
        requestId = open.id;
      }
    }
    const created = await this.templates.create(tx, actor, {
      projectId,
      pattern: variant.pattern,
      variant: nextProjectVariant(await this.templates.variants(tx, projectId, variant.pattern)),
      title: variant.title,
      category: variant.category,
      systemPart: variant.systemPart,
      apparatus: variant.apparatus,
      position: variant.position,
      baseCatalogVersionId: variant.base === undefined ? null : catalogVersionId,
      baseVersion: variant.base?.version ?? null,
      objects: variant.objects,
      b4RequestId: requestId,
    });
    return created.ok ? ok(created.value.id) : err(created.error.code);
  }

  private async importDevice(
    createDevice: ReturnType<FieldDeviceService["beginDeviceImport"]>,
    entry: B5PlannedDevice,
    target: {
      readonly controller: ControllerRow;
      readonly mstpDeviceId: string | null;
      readonly plant: PlantRow;
      readonly projectTemplateId: string | undefined;
    },
  ): Promise<Result<undefined, { readonly reason: string; readonly fatal: boolean }>> {
    const device = entry.device;
    const objects = new Map<string, ImportedStamp>();
    const targets = new Map(entry.objectNames.map(({ row, target }) => [row, target]));
    for (const object of device.objects) {
      const stamp = stampOf(object.changedAt, object.changedBy);
      if (stamp !== undefined) {
        objects.set(targets.get(object.row) ?? object.objectName, stamp);
      }
    }
    const created = await createDevice(
      target.controller.id,
      {
        plantId: target.plant.id,
        mstpDeviceId: target.mstpDeviceId,
        systemPart: device.systemPart,
        apparatus: device.apparatus,
        templatePattern:
          entry.template.kind === "catalog"
            ? entry.template.pattern
            : (entry.template.key.split("|")[0] ?? ""),
        projectTemplateId: target.projectTemplateId ?? null,
        position: device.position,
        enabledOptionals: entry.enabledOptionals,
        placeholderValues: {},
        textIndividual: device.textIndividual === "" ? null : device.textIndividual,
        roomNumber: null,
        bmk: device.bmk ?? null,
      },
      {
        systemPartApparatusText: entry.systemPartApparatusText,
        systemPartText: entry.systemPartText,
        apparatusText: entry.apparatusText,
        objectValues: entry.objectValues,
        responsibility: device.responsibility,
        specification: device.specification,
        stamps: { device: stampOf(device.changedAt, device.changedBy), objects },
      },
    );
    return created.ok
      ? ok(undefined)
      : err({ reason: deviceFailure(created.error), fatal: fatalDeviceFailure(created.error) });
  }
}
