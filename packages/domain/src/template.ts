import type { DescriptionError } from "./description.ts";
import { composeDescription } from "./description.ts";
import type {
  BacnetObject,
  ObjectDataTemplate,
  PlaceholderField,
  PlaceholderValues,
  TemplateObject,
} from "./model.ts";
import { PLACEHOLDER_FIELDS } from "./model.ts";
import type { FieldDeviceNameParts, NameError } from "./naming.ts";
import { buildFieldDeviceName, buildObjectName, FZAG_NAMING_SCHEME } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { BacnetObjectType } from "./values.ts";
import { addressWidth, HW_POINTS } from "./values.ts";

/** Platzhalter in Vorlagen, der pro Feldgerät ausgefüllt werden muss (FA-508, PR-15). */
export const PLACEHOLDER = "???";

/** Adresse eines Objekts im Feldgerät, z. B. AO01; bei NC dreistellig, z. B. NC007. */
export function objectAddress(type: BacnetObjectType, address: number): string {
  return `${type}${String(address).padStart(addressWidth(type), "0")}`;
}

/** PR-14. Bei einem NC-Objekt ist die Adresse die Klasse. Eine optionale Angabe darf ihr nicht widersprechen. */
export function hasNcAddressConflict(
  object: Pick<BacnetObject, "type" | "address">,
  value: number | null | undefined,
): boolean {
  return object.type === "NC" && value !== null && value !== undefined && object.address !== value;
}

export const MAX_TEMPLATE_HW_COUNT = 32_767;

/** T-09 · Im gleichen Typ weiterzählen. Am Bereichsende freie Adressen verwenden. */
export function nextTemplateAddress(
  objects: ReadonlyArray<TemplateObject>,
  type: BacnetObjectType,
  notificationClasses?: ReadonlyArray<number>,
): number | undefined {
  const used = new Set(objects.flatMap((o) => (o.type === type ? [o.address] : [])));
  const limit = 10 ** addressWidth(type);
  if (type === "NC" && notificationClasses !== undefined) {
    return notificationClasses.find((number) => number > 0 && number < limit && !used.has(number));
  }
  const next = Math.max(0, ...used) + 1;
  if (Number.isInteger(next) && next < limit) {
    return next;
  }
  for (let address = 1; address < limit; address++) {
    if (!used.has(address)) {
      return address;
    }
  }
  return undefined;
}

export type TemplateObjectsError =
  | { readonly code: "EMPTY" }
  | { readonly code: "DUPLICATE_ADDRESS"; readonly address: string }
  | { readonly code: "ADDRESS_RANGE"; readonly address: string }
  | { readonly code: "B3"; readonly address: string }
  | {
      readonly code: "HW_POINTS";
      readonly address: string;
      readonly point: (typeof HW_POINTS)[number];
    };

/**
 * Objekte einer Katalog- oder Projektvorlage prüfen: mindestens eines, jede Adresse einmal, zweistellig bzw. bei NC dreistellig,
 * HW-Punkte als Anzahl ≥ 0 (PR-20).
 */
export function checkTemplateObjects(
  objects: ReadonlyArray<TemplateObject>,
  notificationClasses?: ReadonlyArray<number>,
): Result<undefined, TemplateObjectsError> {
  if (objects.length === 0) {
    return err({ code: "EMPTY" });
  }
  const seen = new Set<string>();
  for (const object of objects) {
    const address = objectAddress(object.type, object.address);
    if (seen.has(address)) {
      return err({ code: "DUPLICATE_ADDRESS", address });
    }
    seen.add(address);
    const highest = 10 ** addressWidth(object.type) - 1;
    if (!Number.isInteger(object.address) || object.address < 1 || object.address > highest) {
      return err({ code: "ADDRESS_RANGE", address });
    }
    const nc = object.type === "NC" ? object.address : object.notificationClass;
    if (
      hasNcAddressConflict(object, object.notificationClass) ||
      (notificationClasses !== undefined && nc !== undefined && !notificationClasses.includes(nc))
    ) {
      return err({ code: "B3", address });
    }
    const invalid = HW_POINTS.find((point) => {
      const count = object.hwPoints[point] ?? 0;
      return !Number.isInteger(count) || count < 0 || count > MAX_TEMPLATE_HW_COUNT;
    });
    if (invalid) {
      return err({ code: "HW_POINTS", address, point: invalid });
    }
  }
  return ok(undefined);
}

export function templateObjectsMessage(error: TemplateObjectsError): string {
  switch (error.code) {
    case "EMPTY":
      return "Eine Vorlage braucht mindestens ein Objekt.";
    case "DUPLICATE_ADDRESS":
      return `Die Adresse ${error.address} kommt mehrfach vor.`;
    case "ADDRESS_RANGE":
      return `Die Adresse ${error.address} ist ungültig. Zulässig sind 01–99, bei NC 001–999.`;
    case "B3":
      return `Für ${error.address} eine Meldeklasse aus B3 verwenden. Bei NC müssen Adresse und Meldeklasse übereinstimmen.`;
    case "HW_POINTS":
      return `HW-Punkte bei ${error.address} · Für ${error.point} eine ganze Zahl von 0 bis 32’767 eintragen (PR-20).`;
    default:
      return error satisfies never;
  }
}

/** Offener Platzhalter: Objektadresse, Feld und wie viele `???` dort noch stehen. */
export type OpenPlaceholder = {
  readonly address: string;
  readonly field: PlaceholderField;
  readonly open: number;
  readonly text: string;
};

export type FieldDeviceInput = {
  readonly template: ObjectDataTemplate;
  readonly name: FieldDeviceNameParts;
  /** Text Anlageteil + Apparat aus B4, z. B. «Raum Ventil». */
  readonly systemPartApparatusText: string;
  readonly textIndividual?: string;
  /** Eingeschaltete optionale Objekte, als Adressen wie BI20 (FA-504). */
  readonly enabledOptionals: ReadonlySet<string>;
  /** Werte für `???` pro Objektadresse und Feld, in der Reihenfolge ihres Vorkommens (FA-508). */
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
};

export type ExpandedFieldDevice = {
  readonly fieldDeviceName: string;
  readonly objects: ReadonlyArray<BacnetObject>;
  readonly openPlaceholders: ReadonlyArray<OpenPlaceholder>;
};

export type ExpansionError = (NameError | DescriptionError) & { readonly address?: string };

/** Ersetzt `???` der Reihe nach durch die gegebenen Werte; leere oder fehlende Werte lassen `???` stehen. */
export function fillPlaceholders(text: string, values: ReadonlyArray<string>): string {
  let index = 0;
  return text.replaceAll(PLACEHOLDER, () => {
    const value = values[index]?.trim() ?? "";
    index += 1;
    return value === "" ? PLACEHOLDER : value;
  });
}

/** Anzahl offener `???` in einem Text. */
export function countPlaceholders(text: string): number {
  return text.split(PLACEHOLDER).length - 1;
}

/** Ein Vorlagenobjekt gehört zum Feldgerät, wenn es Basisobjekt ist oder als Option eingeschaltet wurde (FA-504). */
export function isObjectActive(
  object: TemplateObject,
  enabledOptionals: ReadonlySet<string>,
): boolean {
  return !object.optional || enabledOptionals.has(objectAddress(object.type, object.address));
}

/**
 * Erzeugt aus Vorlage und Geräteangaben die materialisierten BACnet-Objekte mit Name, Description,
 * ausgefüllten Platzhaltern und der Liste offener Platzhalter. Grundlage für die Live-Vorschau (FA-503).
 */
export function expandFieldDevice(
  input: FieldDeviceInput,
  scheme = FZAG_NAMING_SCHEME,
): Result<ExpandedFieldDevice, ExpansionError> {
  const fieldDeviceName = buildFieldDeviceName(input.name, scheme);
  if (!fieldDeviceName.ok) {
    return fieldDeviceName;
  }
  const objects: Array<BacnetObject> = [];
  const openPlaceholders: Array<OpenPlaceholder> = [];
  for (const templateObject of input.template.objects) {
    if (!isObjectActive(templateObject, input.enabledOptionals)) {
      continue;
    }
    const address = objectAddress(templateObject.type, templateObject.address);
    const objectName = buildObjectName(
      { ...input.name, objectType: templateObject.type, address: templateObject.address },
      scheme,
    );
    if (!objectName.ok) {
      return err({ ...objectName.error, address });
    }
    const description = composeDescription({
      systemPartApparatusText: input.systemPartApparatusText,
      textIndividual: input.textIndividual,
      textFix: templateObject.textFix,
    });
    if (!description.ok) {
      return err({ ...description.error, address });
    }
    const values = input.placeholderValues[address] ?? {};
    const filled: Partial<Record<PlaceholderField, string>> = {};
    for (const field of PLACEHOLDER_FIELDS) {
      const text = templateObject[field];
      if (text === undefined) {
        continue;
      }
      const value = fillPlaceholders(text, values[field] ?? []);
      filled[field] = value;
      if (countPlaceholders(value) > 0) {
        openPlaceholders.push({ address, field, open: countPlaceholders(value), text: value });
      }
    }
    objects.push({
      type: templateObject.type,
      address: templateObject.address,
      objectName: objectName.value,
      description: description.value,
      textFix: templateObject.textFix,
      textIndividual: input.textIndividual,
      stateText: templateObject.stateText,
      notificationClass: templateObject.notificationClass,
      alarmDefinition: filled.alarmDefinition,
      refObject: templateObject.refObject,
      hwPoints: templateObject.hwPoints,
      gmsVisible: templateObject.gmsVisible,
      unit: templateObject.unit,
      remark: filled.remark,
      responsibility: templateObject.responsibility,
      origin: "template",
    });
  }
  const present = new Set(objects.map((object) => objectAddress(object.type, object.address)));
  return ok({
    fieldDeviceName: fieldDeviceName.value,
    objects: objects.map((object) => ({
      ...object,
      refObject: resolveReference(object.refObject, present),
    })),
    openPlaceholders,
  });
}

/**
 * Ref.Obj. mit Alternativen wie «AO01/BO01» (TL01 einer Ventilvorlage) zeigt auf das Objekt, das das Feldgerät
 * tatsächlich hat: in der Referenzliste 228 1111 00 steht bei einem Ventil mit AO01 nur «AO01» (PR-13). Ist keine
 * Alternative vorhanden, bleibt der Text, und PR-13 meldet ihn.
 */
export function resolveReference(
  reference: string | undefined,
  present: ReadonlySet<string>,
): string | undefined {
  if (reference === undefined || !reference.includes("/")) {
    return reference;
  }
  const found = reference
    .split("/")
    .map((part) => part.trim())
    .filter((part) => present.has(part));
  return found.length === 0 ? reference : found.join("/");
}
