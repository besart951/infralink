import { NUMBER_STATUSES, PROJECT_PHASES, PROJECT_STATUSES, ROOM_KINDS } from "@infralink/domain";
import { z } from "zod";

/** Ein Zeilenumbruch in Namen bricht den B5-Export (Pflichtenheft 3.3). */
const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), "Kein Zeilenumbruch erlaubt");
const optionalText = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === null || value === "" ? null : value));
const version = z.int().positive();
const plantCode = z.int().min(1000).max(9999);
const plantType = z.int().min(11).max(99);
const isoDate = z.iso.date();

const countsSchema = z.object({ fieldDevices: z.int(), objects: z.int() });

const iwsRef = z.object({ id: z.uuid(), letter: z.string(), number: z.int() });

export const iwsCodeSchema = iwsRef.extend({ version: z.int() });
export const iwsCodeBody = z.strictObject({
  letter: z.string().regex(/^[A-Z]$/),
  number: z.int().min(1).max(999),
});
export type IwsCodeBody = z.infer<typeof iwsCodeBody>;
export const changeIwsCodeBody = iwsCodeBody.extend({ version });
export type ChangeIwsCodeBody = z.infer<typeof changeIwsCodeBody>;
/** Umbenannte Object Names; nicht zum Schema passende Namen bleiben und werden genannt (PR-02). */
export const changedIwsCodeSchema = z.object({
  iwsCode: iwsCodeSchema,
  renamed: z.int(),
  skipped: z.array(z.string()),
});
export const iwsImpactSchema = z.object({
  version,
  cabinets: z.int(),
  controllers: z.int(),
  objects: z.int(),
  locked: z.int(),
});

export const buildingGroupSchema = z.object({
  id: z.uuid(),
  number: z.int(),
  name: z.string(),
  sector: z.string().nullable(),
  version: z.int(),
});
export const buildingGroupSummarySchema = buildingGroupSchema.extend({
  iwsCodes: z.array(iwsRef),
  cabinetCount: z.int(),
  counts: countsSchema,
});
const iwsCodeIds = z.array(z.uuid()).max(100);

/** Mit `iwsCodeIds` werden Gruppe und IWS-Zuordnung in einer Transaktion gespeichert (FA-201). */
export const createBuildingGroupBody = z.strictObject({
  number: z.int().min(1).max(999),
  name: singleLine(120),
  sector: optionalText.default(null),
  iwsCodeIds: iwsCodeIds.optional(),
});
export type CreateBuildingGroupBody = z.infer<typeof createBuildingGroupBody>;
export const updateBuildingGroupBody = z.strictObject({
  name: singleLine(120),
  sector: optionalText,
  iwsCodeIds: iwsCodeIds.optional(),
  version,
});
export type UpdateBuildingGroupBody = z.infer<typeof updateBuildingGroupBody>;
export const setIwsCodesBody = z.strictObject({ version, iwsCodeIds });
export type SetIwsCodesBody = z.infer<typeof setIwsCodesBody>;

export const suggestionSchema = z.object({ plantCode: z.int(), cabinetNumber: z.string() });

const cabinetBase = z.object({
  id: z.uuid(),
  buildingGroupId: z.uuid(),
  firstPlant: z.int(),
  suffix: z.int(),
  number: z.string(),
  name: z.string(),
  roomNumber: z.string().nullable(),
  iwsCodeId: z.uuid().nullable(),
  numberStatus: z.enum(NUMBER_STATUSES),
  remark: z.string().nullable(),
  importRemark: z.string().nullable(),
  importIssue: z.string().nullable(),
  version: z.int(),
});
export const cabinetSummarySchema = cabinetBase.extend({
  counts: countsSchema,
  canEdit: z.boolean(),
});
export const cabinetSchema = cabinetBase;

export const createCabinetBody = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("standard"),
      firstPlant: plantCode.optional(),
      plantType: plantType.optional(),
      name: singleLine(40),
      plantName: singleLine(40).optional(),
      plantRoomNumber: optionalText.optional(),
      roomNumber: optionalText.default(null),
      iwsCodeId: z.uuid().nullable().default(null),
      projectId: z.uuid().optional(),
    })
    .refine((body) => body.firstPlant !== undefined || body.plantType !== undefined, {
      message: "Nummer der ersten Anlage oder Anlageart angeben",
      path: ["plantType"],
    }),
  z.strictObject({
    kind: z.literal("media"),
    name: singleLine(40),
    plantName: singleLine(40).optional(),
    plantRoomNumber: optionalText.optional(),
    roomNumber: optionalText.default(null),
    iwsCodeId: z.uuid().nullable().default(null),
    projectId: z.uuid().optional(),
  }),
  /** Schrank «xxx 0000 00» für Anlagen ohne Elektroschema im Archiv FZAG (Nummerierungskatalog 3.1). */
  z.strictObject({
    kind: z.literal("no-schema"),
    name: singleLine(40),
    roomNumber: optionalText.default(null),
    iwsCodeId: z.uuid().nullable().default(null),
    projectId: z.uuid().optional(),
  }),
]);
export type CreateCabinetBody = z.infer<typeof createCabinetBody>;
export const updateCabinetBody = z.strictObject({
  name: singleLine(40),
  roomNumber: optionalText,
  iwsCodeId: z.uuid().nullable(),
  remark: optionalText,
  version,
});
export type UpdateCabinetBody = z.infer<typeof updateCabinetBody>;
export const renumberCabinetBody = z.strictObject({
  firstPlant: plantCode,
  /** Erste Anlage mit umnummerieren (die Oberfläche fragt nach). */
  withPlant: z.boolean().default(false),
  version,
});
export type RenumberCabinetBody = z.infer<typeof renumberCabinetBody>;
export const confirmBody = z.strictObject({ version });
export type ConfirmBody = z.infer<typeof confirmBody>;

export const plantSchema = z.object({
  id: z.uuid(),
  fromPlantDatabase: z.boolean(),
  controlCabinetId: z.uuid(),
  code: z.int(),
  name: z.string(),
  roomNumber: z.string().nullable(),
  numberStatus: z.enum(NUMBER_STATUSES),
  remark: z.string().nullable(),
  importRemark: z.string().nullable(),
  importIssue: z.string().nullable(),
  version: z.int(),
});
const plantViewSchema = plantSchema.extend({ number: z.string(), counts: countsSchema });
export const createPlantBody = z
  .strictObject({
    code: plantCode.optional(),
    plantType: plantType.optional(),
    name: singleLine(40),
    roomNumber: optionalText.default(null),
    /** Schaltschrank-Nr. übernimmt die Anlage, wenn sie tiefer ist als die erste (FA-204; die Oberfläche fragt). */
    withCabinet: z.boolean().default(false),
  })
  .refine((body) => body.code !== undefined || body.plantType !== undefined, {
    message: "Anlagenummer oder Anlageart angeben",
    path: ["plantType"],
  });
export type CreatePlantBody = z.infer<typeof createPlantBody>;
export const updatePlantBody = z.strictObject({
  name: singleLine(40).optional(),
  roomNumber: optionalText.optional(),
  remark: optionalText,
  version,
});
export type UpdatePlantBody = z.infer<typeof updatePlantBody>;
export const renumberPlantBody = z.strictObject({
  code: plantCode,
  /** Schaltschrank-Nr. mitführen, wenn dies die erste Anlage ist oder die neue Nummer tiefer ist (FA-204; die Oberfläche fragt). */
  withCabinet: z.boolean().default(false),
  version,
});
export type RenumberPlantBody = z.infer<typeof renumberPlantBody>;
export const renumberedPlantSchema = z.object({
  plant: plantSchema,
  renamed: z.int(),
  skipped: z.array(z.string()),
  cabinetRenumbered: z.boolean(),
});

export const roomSchema = z.object({
  id: z.uuid(),
  plantId: z.uuid(),
  kind: z.enum(ROOM_KINDS),
  index: z.int(),
  code: z.string(),
  numberConfirmed: z.boolean(),
  roomNumber: z.string(),
  name: z.string(),
  version: z.int(),
});
export const createRoomBody = z.strictObject({
  kind: z.enum(ROOM_KINDS),
  roomNumber: singleLine(40),
  name: singleLine(120),
});
export type CreateRoomBody = z.infer<typeof createRoomBody>;
export const roomDeviceSchema = z.object({
  id: z.uuid(),
  version,
  gaDevice: z.string(),
  tag: z.string(),
  roomNumber: z.string().nullable(),
  unverifiedRoomNumber: z.string().nullable(),
  mountingLocation: z.string().nullable(),
  textIndividual: z.string().nullable(),
  canEdit: z.boolean(),
  lockedBy: z.string().nullable(),
});
export const updateRoomBody = z.strictObject({
  roomNumber: singleLine(40),
  // Beim Bestätigen einer B5-Nummer darf der noch unbekannte Raumname leer bleiben.
  name: z.union([singleLine(120), z.literal("")]),
  version,
  devices: z
    .array(z.strictObject({ id: z.uuid(), version }))
    .refine(
      (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
      "Jedes Feldgerät nur einmal auswählen",
    )
    .default([]),
});
export type UpdateRoomBody = z.infer<typeof updateRoomBody>;

const headerFields = {
  description: z.string().trim().max(200),
  location: z.string().trim().max(200),
  ipAddress: z.string().trim().max(15),
  subnetMask: z.string().trim().max(15),
  gateway: z.string().trim().max(15),
  vlan: z.string().trim().max(20).nullable(),
};
export const mstpSchema = z.object({
  id: z.uuid(),
  controllerId: z.uuid(),
  letter: z.string(),
  gaDevice: z.string(),
  name: z.string(),
  version: z.int(),
});
export const controllerSchema = z.object({
  id: z.uuid(),
  controlCabinetId: z.uuid(),
  letter: z.string(),
  deviceInstance: z.int(),
  ...headerFields,
  status: z.string(),
  version: z.int(),
});
const controllerViewSchema = controllerSchema.extend({
  canEditHeader: z.boolean(),
  canEditStructure: z.boolean(),
  deviceName: z.string().nullable(),
  plantIds: z.array(z.uuid()),
  plantCounts: z.array(countsSchema.extend({ plantId: z.uuid(), direct: countsSchema })),
  counts: countsSchema,
  mstpDevices: z.array(mstpSchema.extend({ counts: countsSchema })),
});
export const savedControllerSchema = z.object({
  controller: controllerSchema,
  gatewayOutsideSubnet: z.boolean(),
});
export const createControllerBody = z.strictObject({
  ...headerFields,
  expected: z
    .strictObject({ letter: z.string().regex(/^[A-Z]$/), deviceName: z.string().nullable() })
    .optional(),
  description: headerFields.description.default(""),
  location: headerFields.location.default(""),
  ipAddress: headerFields.ipAddress.default(""),
  subnetMask: headerFields.subnetMask.default(""),
  gateway: headerFields.gateway.default(""),
  vlan: headerFields.vlan.default(null),
  deviceInstance: z.int().optional(),
  plantIds: z.array(z.uuid()).max(99).default([]),
});
export type CreateControllerBody = z.infer<typeof createControllerBody>;
export const updateControllerBody = z.strictObject({
  ...headerFields,
  deviceInstance: z.int(),
  version,
});
export type UpdateControllerBody = z.infer<typeof updateControllerBody>;
export const setPlantsBody = z.strictObject({ version, plantIds: z.array(z.uuid()).max(99) });
export type SetPlantsBody = z.infer<typeof setPlantsBody>;
export const createMstpBody = z.strictObject({
  name: singleLine(120),
  expectedGaDevice: z
    .string()
    .regex(/^[A-Z][B-Z]A$/)
    .optional(),
});
export type CreateMstpBody = z.infer<typeof createMstpBody>;
export const renameMstpBody = z.strictObject({ name: singleLine(120), version });
export type RenameMstpBody = z.infer<typeof renameMstpBody>;

export const explorerSearchSchema = z.object({
  total: z.int(),
  entries: z.array(
    z.object({
      cabinetId: z.uuid(),
      canOpenObjectLists: z.boolean(),
      number: z.string(),
      cabinetName: z.string(),
      groupName: z.string(),
      iws: z.string().nullable(),
      gaDevice: z.string().nullable(),
      deviceName: z.string().nullable(),
      description: z.string(),
      ipAddress: z.string(),
    }),
  ),
});

export const cabinetDetailSchema = cabinetSummarySchema.extend({
  canOpenObjectLists: z.boolean(),
  hasB5Reference: z.boolean(),
  controllerSuggestion: z
    .object({
      letter: z.string(),
      deviceName: z.string().nullable(),
      deviceInstance: z.int().nullable(),
      instanceTaken: z.boolean(),
    })
    .nullable(),
  buildingGroup: buildingGroupSchema,
  iwsCode: iwsCodeSchema.nullable(),
  plants: z.array(plantViewSchema),
  controllers: z.array(controllerViewSchema),
});

export const projectSchema = z.object({
  /** FA-820 · Sicht des aktuellen Kontos in der Projektliste. */
  costing: z.enum(["offers", "firm"]).nullable().optional(),
  id: z.uuid(),
  name: z.string(),
  phase: z.enum(PROJECT_PHASES),
  startDate: z.string(),
  endDate: z.string(),
  status: z.enum(PROJECT_STATUSES),
  closedAt: z.string().nullable(),
  /** Gebundene Katalogversion; ohne Bindung gilt die neueste veröffentlichte (FA-402). */
  catalogVersionId: z.uuid().nullable(),
  cabinetIds: z.array(z.uuid()),
  version: z.int(),
});
const projectFields = {
  name: singleLine(120),
  phase: z.enum(PROJECT_PHASES),
  startDate: isoDate,
  endDate: isoDate,
};
const datesInOrder = (body: { readonly startDate?: string; readonly endDate?: string }): boolean =>
  body.startDate === undefined || body.endDate === undefined || body.endDate >= body.startDate;
const datesMessage = { message: "Das Enddatum liegt vor dem Start", path: ["endDate"] };
export const createProjectBody = z
  .strictObject({ ...projectFields, phase: projectFields.phase.default("phase-3") })
  .refine(datesInOrder, datesMessage);
export type CreateProjectBody = z.infer<typeof createProjectBody>;
export const updateProjectBody = z
  .strictObject({ ...projectFields, version })
  .refine(datesInOrder, datesMessage);
export type UpdateProjectBody = z.infer<typeof updateProjectBody>;
export const projectStatusBody = z.strictObject({ version });
export type ProjectStatusBody = z.infer<typeof projectStatusBody>;
