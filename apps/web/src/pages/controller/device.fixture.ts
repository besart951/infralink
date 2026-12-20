import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";

export const DEVICE = "00000000-0000-4000-8000-000000000001";

export function object(values: Partial<ObjectRowDto>): ObjectRowDto {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    fieldDeviceId: DEVICE,
    type: "AO",
    address: 1,
    objectName: "B015_228_2111_BAA_R03Vtl32_AO01",
    description: "Raum Ventil 1-146 Stellsignal",
    textFix: "Stellsignal",
    textIndividual: null,
    stateText: null,
    notificationClass: null,
    alarmDefinition: null,
    refObject: null,
    hwPoints: { DO: 0, AO: 1, DI: 0, AI: 0 },
    gmsVisible: true,
    bmk: null,
    unit: "%",
    remark: null,
    instanceNumber: null,
    size: null,
    responsibility: "P",
    origin: "template",
    overrides: [],
    version: 1,
    ...values,
  };
}

/** R03Vtl32 aus T-04 mit Stellsignal, ausgeschalteter Rückmeldung und einem eigenen Objekt. */
export const detail: DeviceDetailDto = {
  device: {
    id: DEVICE,
    controllerId: "00000000-0000-4000-8000-0000000000c1",
    catalogVersionId: "00000000-0000-4000-8000-0000000000d1",
    name: "B015_228_2111_BAA_R03Vtl32",
    plantId: "00000000-0000-4000-8000-0000000000e1",
    plantCode: 2111,
    mstpDeviceId: null,
    systemPart: "R03",
    apparatus: "Vtl",
    position: 32,
    roomNumber: "1-146",
    textIndividual: "1-146",
    bmk: null,
    responsibility: "P",
    templatePattern: "AaaVtlNN",
    templateVersion: 1,
    projectTemplateId: null,
    enabledOptionals: [],
    placeholderValues: {},
    specification: {},
    version: 4,
  },
  objects: [
    object({}),
    object({
      id: "00000000-0000-4000-8000-0000000000a2",
      type: "BV",
      objectName: "B015_228_2111_BAA_R03Vtl32_BV05",
      address: 5,
      textFix: "Sperre",
      origin: "custom",
    }),
  ],
  templateValues: {},
  optionals: [{ address: "AI01", textFix: "Rueckmeldung", group: "(Optional Rueckmeldung)" }],
  openPlaceholders: [],
  findings: [],
  update: null,
  canEdit: ["structure", "p-object", "u-object"],
};
