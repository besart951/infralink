import type { paths } from "@infralink/api-client";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";

/**
 * Entwurf der Controller-Ansicht (FA-554). Jede Zeile der Objekttabelle ist ein Entwurfseintrag mit dem Schlüssel
 * `Gerät/Objekt`; ausgeschaltete Optionen haben noch kein Objekt und heissen `Gerät/opt:AI01`.
 */
const DRAFT_FIELDS = ["textFix", "stateText", "nc", "active"] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];

export type DraftRow = Readonly<Record<DraftField, string>> & { readonly version: number };

export type SaveBody =
  paths["/field-devices/{id}"]["put"]["requestBody"]["content"]["application/json"];

type ObjectValues = SaveBody["objectValues"][string];

export function objectKey(deviceId: string, objectId: string): string {
  return `${deviceId}/${objectId}`;
}

export function optionalKey(deviceId: string, address: string): string {
  return `${deviceId}/opt:${address}`;
}

export function deviceOfKey(key: string): string {
  return key.slice(0, key.indexOf("/"));
}

export function addressOf(object: { readonly type: string; readonly address: number }): string {
  return `${object.type}${String(object.address).padStart(object.type === "NC" ? 3 : 2, "0")}`;
}

/** Gespeicherter Stand einer Objektzeile als Entwurfszeile. */
export function draftRowOf(object: ObjectRowDto, optional: boolean): DraftRow {
  return {
    textFix: object.textFix,
    stateText: object.stateText ?? "",
    nc: object.notificationClass === null ? "" : String(object.notificationClass),
    active: optional ? "true" : "",
    version: object.version,
  };
}

/** Ausgeschaltete Option: noch kein Objekt, nur der Schalter ist bearbeitbar. */
export function inactiveOptionalRow(textFix: string): DraftRow {
  return { textFix, stateText: "", nc: "", active: "false", version: 0 };
}

function valuesOfRow(object: ObjectRowDto): ObjectValues {
  return {
    textFix: object.textFix,
    textIndividual: object.textIndividual,
    stateText: object.stateText,
    notificationClass: object.notificationClass,
    alarmDefinition: object.alarmDefinition,
    gmsVisible: object.gmsVisible,
    refObject: object.refObject,
    hwPoints: object.hwPoints,
    unit: object.unit,
    remark: object.remark,
    bmk: object.bmk,
    responsibility: object.responsibility,
    instanceNumber: object.instanceNumber,
  };
}

/** Meldeklasse leer oder ganze Zahl 0–255 (PR-14 prüft der Server gegen B3). */
export function parseNc(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") {
    return null;
  }
  const value = Number(trimmed);
  return Number.isInteger(value) && value >= 0 && value <= 255 ? value : undefined;
}

/**
 * Vollständiger Speicherstand eines Feldgeräts aus dem geladenen Detail und den Entwurfsänderungen. Der Server
 * vergleicht jedes Objekt mit der Vorlage und bestimmt daraus Abweichungen und den Rechtebereich (PR-18, 2.3).
 */
export function saveBodyOf(
  detail: DeviceDetailDto,
  baseVersion: number,
  changes: ReadonlyMap<string, ReadonlyMap<DraftField, string>>,
): SaveBody {
  const deviceId = detail.device.id;
  const enabled = new Set(detail.device.enabledOptionals);
  for (const optional of detail.optionals) {
    const active = changes.get(optionalKey(deviceId, optional.address))?.get("active");
    if (active === "true") {
      enabled.add(optional.address);
    }
  }
  const optionalAddresses = new Set(detail.optionals.map((optional) => optional.address));
  const merged = (object: ObjectRowDto): ObjectValues => {
    const fields = changes.get(objectKey(deviceId, object.id));
    const textFix = fields?.get("textFix");
    const stateText = fields?.get("stateText");
    const nc = fields?.get("nc");
    const values = valuesOfRow(object);
    return {
      ...values,
      textFix: textFix ?? values.textFix,
      stateText: stateText === undefined ? values.stateText : stateText === "" ? null : stateText,
      notificationClass: nc === undefined ? values.notificationClass : (parseNc(nc) ?? null),
    };
  };
  const objectValues: Record<string, ObjectValues> = {};
  const customObjects: Array<SaveBody["customObjects"][number]> = [];
  for (const object of detail.objects) {
    const address = addressOf(object);
    if (changes.get(objectKey(deviceId, object.id))?.get("active") === "false") {
      enabled.delete(address);
      continue;
    }
    if (object.origin === "custom") {
      customObjects.push({ ...merged(object), type: object.type, address: object.address });
    } else if (!optionalAddresses.has(address) || enabled.has(address)) {
      objectValues[address] = merged(object);
    }
  }
  return {
    version: baseVersion,
    position: detail.device.position,
    textIndividual: detail.device.textIndividual,
    roomNumber: detail.device.roomNumber,
    bmk: detail.device.bmk,
    responsibility: detail.device.responsibility,
    enabledOptionals: [...enabled],
    placeholderValues: detail.device.placeholderValues,
    specification: detail.device.specification,
    objectValues,
    customObjects,
  };
}
