import { fillPlaceholders, objectAddress } from "@infralink/domain";
import type { paths } from "@infralink/api-client";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";

/**
 * Entwurf der Controller-Ansicht (FA-554). Jede Zeile der Objekttabelle ist ein Entwurfseintrag mit dem Schlüssel
 * `Gerät/Objekt`; ausgeschaltete Optionen haben noch kein Objekt und heissen `Gerät/opt:AI01`.
 */
const DRAFT_FIELDS = [
  "textFix",
  "stateText",
  "nc",
  "active",
  "objectText",
  "alarmDefinition",
  "textIndividual",
  "roomNumber",
  "remark",
  "gmsVisible",
  "bmk",
  "placeholder",
] as const;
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

/** Angaben am Feldgerät selbst: Text individuell und BMK (FA-505, FA-511). */
export function deviceKey(deviceId: string): string {
  return `${deviceId}/device`;
}

/** Werte für «???» eines Objektfelds, mit «;» getrennt (FA-508). */
export function placeholderKey(
  deviceId: string,
  address: string,
  field: "alarmDefinition" | "remark",
): string {
  return `${deviceId}/ph:${address}:${field}`;
}

/** FA-708: Lokale Platzhalter bleiben auch nach dem Leeren im anderen Entwurf sichtbar. */
export function changedPlaceholders(id: string, keys: Iterable<string>) {
  const result: Array<{ address: string; field: "alarmDefinition" | "remark" }> = [];
  for (const key of keys) {
    if (!key.startsWith(id + "/ph:")) {
      continue;
    }
    const [, address, field] = key.split(":");
    if (address && (field === "alarmDefinition" || field === "remark")) {
      result.push({ address, field });
    }
  }
  return result;
}

/** Nie Eingaben für ein zwischenzeitlich entferntes Objekt als gespeichert quittieren. */
export function missingDraftTarget(detail: DeviceDetailDto, keys: Iterable<string>) {
  const id = detail.device.id;
  const valid = new Set([
    deviceKey(id),
    ...detail.optionals.map((item) => optionalKey(id, item.address)),
  ]);
  for (const object of detail.objects) {
    valid.add(objectKey(id, object.id));
    valid.add(placeholderKey(id, addressOf(object), "alarmDefinition"));
    valid.add(placeholderKey(id, addressOf(object), "remark"));
  }
  return [...keys].some((key) => !valid.has(key));
}

export function deviceOfKey(key: string): string {
  return key.slice(0, key.indexOf("/"));
}

export function addressOf(object: Pick<ObjectRowDto, "type" | "address">): string {
  return objectAddress(object.type, object.address);
}

/** Pro Feld ein Eintrag für Rückgängig und Konflikte. Leer erbt, «=» allein leert bewusst.
 * Auch ein eigener Wert mit führendem Gleichheitszeichen bleibt verlustfrei. */
export function ownValue(value: string): string {
  return "=" + value;
}

export function readOverride(value: string): string | undefined {
  return value === "" ? undefined : value.slice(1);
}

/** Gespeicherte Bezeichnung erhalten. Bei abweichenden Importformaten keinen Präfix erraten. */
export function descriptionPrefix(object: ObjectRowDto, individual: string): string | undefined {
  const suffix = [object.textIndividual?.trim(), object.textFix.trim()].filter(Boolean).join(" ");
  if (!object.description.endsWith(suffix)) {
    return undefined;
  }
  const designation = object.description
    .slice(0, object.description.length - suffix.length)
    .trimEnd();
  return [designation, individual.trim()].filter(Boolean).join(" ");
}

/** Eigene Objekte haben keine Liste von Vorlagenabweichungen. */
function objectOverrides(object: ObjectRowDto, detail: DeviceDetailDto) {
  const deviceText = detail.device.textIndividual;
  const custom = object.origin === "custom";
  const hasText = custom
    ? object.textIndividual !== null && object.textIndividual !== deviceText
    : object.overrides.includes("textIndividual");
  const hasAlarm = custom
    ? object.alarmDefinition !== null
    : object.overrides.includes("alarmDefinition");
  const address = addressOf(object);
  const pattern = custom ? undefined : detail.templateValues[address]?.["remarkPattern"];
  const fromTemplate =
    typeof pattern === "string"
      ? fillPlaceholders(pattern, detail.device.placeholderValues[address]?.remark ?? [])
      : null;
  return {
    remark: object.remark === fromTemplate ? "" : ownValue(object.remark ?? ""),
    objectText: hasText ? ownValue(object.textIndividual ?? "") : "",
    alarmDefinition: hasAlarm ? ownValue(object.alarmDefinition ?? "") : "",
  };
}

/** Gespeicherter Stand einer Objektzeile als Entwurfszeile. */
export function draftRowOf(
  object: ObjectRowDto,
  optional: boolean,
  detail: DeviceDetailDto,
): DraftRow {
  return {
    ...EMPTY_ROW,
    ...objectOverrides(object, detail),
    bmk: object.bmk ?? "",
    gmsVisible: String(object.gmsVisible),
    textFix: object.textFix,
    stateText: object.stateText ?? "",
    nc: object.notificationClass === null ? "" : String(object.notificationClass),
    active: optional ? "true" : "",
    version: object.version,
  };
}

const EMPTY_ROW: DraftRow = {
  textFix: "",
  stateText: "",
  nc: "",
  active: "",
  objectText: "",
  alarmDefinition: "",
  textIndividual: "",
  roomNumber: "",
  remark: "",
  gmsVisible: "",
  bmk: "",
  placeholder: "",
  version: 0,
};

/** Ausgeschaltete Option: noch kein Objekt, nur der Schalter ist bearbeitbar. */
export function inactiveOptionalRow(textFix: string): DraftRow {
  return { ...EMPTY_ROW, textFix, active: "false" };
}

/** Gespeicherter Stand der Geräteangaben als Entwurfszeile. */
export function deviceRowOf(detail: DeviceDetailDto): DraftRow {
  return {
    ...EMPTY_ROW,
    textIndividual: detail.device.textIndividual ?? "",
    roomNumber: detail.device.roomNumber ?? "",
    bmk: detail.device.bmk ?? "",
    version: detail.device.version,
  };
}

/** Gespeicherte Platzhalterwerte eines Objektfelds als Entwurfszeile. */
export function placeholderRowOf(
  detail: DeviceDetailDto,
  address: string,
  field: "alarmDefinition" | "remark",
): DraftRow {
  return {
    ...EMPTY_ROW,
    placeholder: (detail.device.placeholderValues[address]?.[field] ?? []).join("; "),
    version: detail.device.version,
  };
}

function valuesOfRow(
  object: ObjectRowDto,
  detail: DeviceDetailDto,
  fields: ReadonlyMap<DraftField, string> | undefined,
): ObjectValues {
  const stored = objectOverrides(object, detail);
  const alarm = fields?.get("alarmDefinition");
  const remark = fields?.get("remark") ?? stored.remark;
  const gms = fields?.get("gmsVisible");
  const storedAlarm = stored.alarmDefinition === "" ? undefined : object.alarmDefinition;
  return {
    textFix: object.textFix,
    // Ohne eigene Abweichung folgen Text-Individuell und ausgefüllte Platzhalter dem Gerät (FA-505, FA-508).
    textIndividual: readOverride(fields?.get("objectText") ?? stored.objectText) ?? null,
    stateText: object.stateText,
    notificationClass: object.notificationClass,
    alarmDefinition:
      alarm === undefined ? storedAlarm : alarm === ownValue("") ? null : readOverride(alarm),
    gmsVisible: gms === undefined ? object.gmsVisible : gms === "true",
    refObject: object.refObject,
    hwPoints: object.hwPoints,
    unit: object.unit,
    remark:
      !fields?.has("remark") && stored.remark !== ""
        ? object.remark
        : remark === ownValue("")
          ? null
          : readOverride(remark),
    bmk: nullable(fields?.get("bmk"), object.bmk),
    responsibility: object.responsibility,
    instanceNumber: object.instanceNumber,
    // Grösse pro Objekt kommt aus dem B5-Import und bleibt beim Speichern erhalten (Pflichtenheft 3.2).
    size: object.size,
  };
}

/** Entwurfswert eines Textfelds: unverändert, geleert (`null`) oder neu. */
function nullable(text: string | undefined, stored: string | null): string | null {
  return text === undefined ? stored : text.trim() === "" ? null : text.trim();
}

/** Meldeklasse leer oder ganze Zahl 0–255 (PR-14 prüft der Server gegen B3). */
export function parseNc(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") {
    return null;
  }
  if (!/^\d{1,3}$/.test(trimmed)) {
    return undefined;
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
    const values = valuesOfRow(object, detail, fields);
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
  const own = changes.get(deviceKey(deviceId));
  const textIndividual = own?.get("textIndividual");
  const bmk = own?.get("bmk");
  const placeholderValues: SaveBody["placeholderValues"] = { ...detail.device.placeholderValues };
  for (const [key, fields] of changes) {
    const match = /\/ph:([A-Z]{2}\d{2,3}):(alarmDefinition|remark)$/.exec(key);
    const value = fields.get("placeholder");
    const address = match?.[1];
    const field = match?.[2];
    if (
      address === undefined ||
      value === undefined ||
      (field !== "alarmDefinition" && field !== "remark")
    ) {
      continue;
    }
    // Leer heisst wieder offen: «???» bleibt stehen (FA-508).
    const { [field]: _cleared, ...rest } = placeholderValues[address] ?? {};
    placeholderValues[address] =
      value.trim() === ""
        ? rest
        : { ...rest, [field]: value.split(";").map((part) => part.trim()) };
  }
  return {
    version: baseVersion,
    position: detail.device.position,
    textIndividual: nullable(textIndividual, detail.device.textIndividual),
    roomNumber: nullable(own?.get("roomNumber"), detail.device.roomNumber),
    bmk: nullable(bmk, detail.device.bmk),
    responsibility: detail.device.responsibility,
    enabledOptionals: [...enabled],
    placeholderValues,
    specification: detail.device.specification,
    objectValues,
    customObjects,
  };
}
