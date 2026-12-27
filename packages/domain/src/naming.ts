import { isInvalidRoomCode } from "./b4.ts";
import type { IwsCode } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { BacnetObjectType } from "./values.ts";
import { addressWidth, assertNever, BACNET_OBJECT_TYPES, isOneOf } from "./values.ts";

/**
 * Namensschema für Device Name, Feldgerät und BACnet Object Name (Pflichtenheft 3.4).
 * Das Schema ist eine Mandanteneinstellung; für die FZAG gilt der Nummerierungskatalog Elektro 1.2.
 */

export const NAME_SEGMENTS = [
  "iws",
  "buildingGroup",
  "plant",
  "gaDevice",
  "deviceTag",
  "object",
] as const;
export type NameSegment = (typeof NAME_SEGMENTS)[number];

export type NamingScheme = {
  readonly separator: string;
  /** Reihenfolge der Bausteine. Device Name endet nach `gaDevice`, Feldgerät nach `deviceTag`. */
  readonly segments: ReadonlyArray<NameSegment>;
};

/** `B015_228_2111_BAA_R03Vtl14_AO01` */
export const FZAG_NAMING_SCHEME: NamingScheme = {
  separator: "_",
  segments: ["iws", "buildingGroup", "plant", "gaDevice", "deviceTag", "object"],
};

export type DeviceNameParts = {
  readonly iws: IwsCode;
  readonly buildingGroup: number;
  /** Anlageart + Laufnummer; beim Device Name die erste Anlage des Schaltschranks. */
  readonly plant: number;
  readonly gaDevice: string;
};

export type FieldDeviceNameParts = DeviceNameParts & {
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
};

export type ObjectNameParts = FieldDeviceNameParts & {
  readonly objectType: BacnetObjectType;
  readonly address: number;
};

/** Ein Baustein fehlt oder ist ungültig: Verstoss gegen PR-02. */
export type NameError = {
  readonly code: "PR-02";
  readonly segment: NameSegment;
  readonly value: string;
};

const CONTROLLER_LETTER = /^[A-Z]$/;
const IWS = /^([A-Z])(\d{3})$/;
const BUILDING_GROUP = /^\d{3}$/;
const PLANT = /^\d{4}$/;
const GA_DEVICE = /^[A-Z]{3}$/;
const DEVICE_TAG = /^([A-Za-z0-9]{3})([A-Za-z0-9]{3})(\d{2})$/;
const OBJECT = /^([A-Z]{2})(\d{2,3})$/;
const CODE3 = /^[A-Za-z0-9]{3}$/;

function nameError(segment: NameSegment, value: string | number): Result<never, NameError> {
  return err({ code: "PR-02", segment, value: String(value) });
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

/**
 * Stellen 1–4: IWS-Buchstabe + dreistellige IWS-Nummer. B15 → B015.
 */
export function formatIwsSegment(iws: IwsCode): Result<string, NameError> {
  if (!CONTROLLER_LETTER.test(iws.letter) || !inRange(iws.number, 1, 999)) {
    return nameError("iws", `${iws.letter}${iws.number}`);
  }
  return ok(`${iws.letter}${pad(iws.number, 3)}`);
}

/**
 * GA-Gerät aus Controller-, MS/TP- und Geräteart-Buchstabe. Ohne MS/TP-Gerät «A»: Controller B → BAA (Pflichtenheft 3.3).
 */
export function formatGaDevice(
  controller: string,
  mstp = "A",
  deviceType = "A",
): Result<string, NameError> {
  const value = `${controller}${mstp}${deviceType}`;
  return CONTROLLER_LETTER.test(controller) &&
    CONTROLLER_LETTER.test(mstp) &&
    CONTROLLER_LETTER.test(deviceType)
    ? ok(value)
    : nameError("gaDevice", value);
}

/** FA-205, FA-209: Das eigene Blatt einer SPS, ohne MS/TP-Gerät. Ungültige Pfade liefern keine Kennung. */
export function controllerGaDevice(letter: string): string {
  const ga = formatGaDevice(letter);
  return ga.ok ? ga.value : "";
}

function formatSegment(
  segment: NameSegment,
  parts: Partial<ObjectNameParts>,
): Result<string, NameError> {
  switch (segment) {
    case "iws":
      return parts.iws === undefined ? nameError(segment, "") : formatIwsSegment(parts.iws);
    case "buildingGroup":
      return parts.buildingGroup !== undefined && inRange(parts.buildingGroup, 1, 999)
        ? ok(pad(parts.buildingGroup, 3))
        : nameError(segment, parts.buildingGroup ?? "");
    case "plant":
      return parts.plant !== undefined && inRange(parts.plant, 1000, 9999)
        ? ok(String(parts.plant))
        : nameError(segment, parts.plant ?? "");
    case "gaDevice":
      return parts.gaDevice !== undefined && GA_DEVICE.test(parts.gaDevice)
        ? ok(parts.gaDevice)
        : nameError(segment, parts.gaDevice ?? "");
    case "deviceTag": {
      const { systemPart = "", apparatus = "", position } = parts;
      const tag = `${systemPart}${apparatus}${position === undefined ? "" : pad(position, 2)}`;
      return CODE3.test(systemPart) &&
        !isInvalidRoomCode(systemPart) &&
        CODE3.test(apparatus) &&
        position !== undefined &&
        inRange(position, 1, 99)
        ? ok(tag)
        : nameError(segment, tag);
    }
    case "object": {
      const { objectType, address } = parts;
      if (objectType === undefined || address === undefined) {
        return nameError(segment, `${objectType ?? ""}${address ?? ""}`);
      }
      // Zweistellig, bei NC dreistellig = Meldeklasse (_NC007).
      const width = addressWidth(objectType);
      const value = `${objectType}${pad(address, width)}`;
      return inRange(address, 1, 10 ** width - 1) ? ok(value) : nameError(segment, value);
    }
    default:
      return assertNever(segment);
  }
}

function buildName(
  scheme: NamingScheme,
  parts: Partial<ObjectNameParts>,
  lastSegment: NameSegment,
): Result<string, NameError> {
  const end = scheme.segments.indexOf(lastSegment);
  if (end < 0) {
    return nameError(lastSegment, "");
  }
  const formatted: Array<string> = [];
  for (const segment of scheme.segments.slice(0, end + 1)) {
    const result = formatSegment(segment, parts);
    if (!result.ok) {
      return result;
    }
    formatted.push(result.value);
  }
  return ok(formatted.join(scheme.separator));
}

/** Device Name eines Controllers, z. B. `B015_228_1111_BAA` (erste Anlage des Schaltschranks). */
export function buildDeviceName(
  parts: DeviceNameParts,
  scheme = FZAG_NAMING_SCHEME,
): Result<string, NameError> {
  return buildName(scheme, parts, "gaDevice");
}

/** Name eines Feldgeräts, z. B. `B015_228_2111_BAA_R03Vtl14`. */
export function buildFieldDeviceName(
  parts: FieldDeviceNameParts,
  scheme = FZAG_NAMING_SCHEME,
): Result<string, NameError> {
  return buildName(scheme, parts, "deviceTag");
}

/** BACnet Object Name, z. B. `B015_228_2111_BAA_R03Vtl14_AO01`. */
export function buildObjectName(
  parts: ObjectNameParts,
  scheme = FZAG_NAMING_SCHEME,
): Result<string, NameError> {
  return buildName(scheme, parts, "object");
}

/** Bausteine eines zerlegten Namens; Teile, die das Schema des Mandanten nicht enthält, fehlen. */
export type ParsedObjectName = Partial<ObjectNameParts>;

type ParsedParts = { -readonly [K in keyof ObjectNameParts]?: ObjectNameParts[K] };

/**
 * Zerlegt einen Object Name nach dem Schema des Mandanten; leere oder ungültige Teile ergeben PR-02.
 * Verlangt werden nur die Bausteine, die das Schema enthält (FA-101).
 */
export function parseObjectName(
  name: string,
  scheme = FZAG_NAMING_SCHEME,
): Result<ParsedObjectName, NameError> {
  const values = name.split(scheme.separator);
  const parts: ParsedParts = {};
  for (const [index, segment] of scheme.segments.entries()) {
    const value = values[index] ?? "";
    switch (segment) {
      case "iws": {
        const match = IWS.exec(value);
        if (match?.[1] === undefined || match[2] === undefined) {
          return nameError(segment, value);
        }
        parts.iws = { letter: match[1], number: Number(match[2]) };
        break;
      }
      case "buildingGroup":
        if (!BUILDING_GROUP.test(value)) {
          return nameError(segment, value);
        }
        parts.buildingGroup = Number(value);
        break;
      case "plant":
        if (!PLANT.test(value)) {
          return nameError(segment, value);
        }
        parts.plant = Number(value);
        break;
      case "gaDevice":
        if (!GA_DEVICE.test(value)) {
          return nameError(segment, value);
        }
        parts.gaDevice = value;
        break;
      case "deviceTag": {
        const match = DEVICE_TAG.exec(value);
        if (
          match?.[1] === undefined ||
          isInvalidRoomCode(match[1]) ||
          match[2] === undefined ||
          match[3] === undefined
        ) {
          return nameError(segment, value);
        }
        parts.systemPart = match[1];
        parts.apparatus = match[2];
        parts.position = Number(match[3]);
        break;
      }
      case "object": {
        const match = OBJECT.exec(value);
        if (
          match?.[1] === undefined ||
          match[2] === undefined ||
          !isOneOf(BACNET_OBJECT_TYPES, match[1]) ||
          match[2].length !== addressWidth(match[1])
        ) {
          return nameError(segment, value);
        }
        parts.objectType = match[1];
        parts.address = Number(match[2]);
        break;
      }
      default:
        return assertNever(segment);
    }
  }
  if (values.length !== scheme.segments.length) {
    return nameError("object", values.slice(scheme.segments.length).join(scheme.separator));
  }
  return ok({ ...parts });
}

/** FA-805, FA-819 · Gleiches Namensschema für verknüpfte und frei gewählte Geräte im Projekt. */
export function projectDeviceName(
  d: {
    controllerLetter: string;
    mstpLetter: string | null;
    mstpType: string | null;
    iwsLetter: string | null;
    iwsNumber: number | null;
    buildingGroup: number;
    plantCode: number;
    systemPart: string;
    apparatus: string;
    position: number;
  },
  scheme: NamingScheme,
) {
  const ga = formatGaDevice(d.controllerLetter, d.mstpLetter ?? undefined, d.mstpType ?? undefined);
  const name = buildFieldDeviceName(
    {
      iws: { letter: d.iwsLetter ?? "", number: d.iwsNumber ?? 0 },
      buildingGroup: d.buildingGroup,
      plant: d.plantCode,
      gaDevice: ga.ok ? ga.value : "",
      systemPart: d.systemPart,
      apparatus: d.apparatus,
      position: d.position,
    },
    scheme,
  );
  return name.ok ? name.value : "";
}
