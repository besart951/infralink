import type { DescriptionError } from "./description.ts";
import { composeDescription } from "./description.ts";
import type {
  BacnetObject,
  ObjectDataTemplate,
  PlaceholderValues,
  TemplateObject,
} from "./model.ts";
import type { FieldDeviceNameParts, NameError } from "./naming.ts";
import { buildFieldDeviceName, buildObjectName, FZAG_NAMING_SCHEME } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { BacnetObjectType } from "./values.ts";
import { addressWidth } from "./values.ts";

/** Platzhalter in Vorlagen, der pro Feldgerät ausgefüllt werden muss (FA-508, PR-15). */
export const PLACEHOLDER = "???";

/** Adresse eines Objekts im Feldgerät, z. B. AO01; bei NC dreistellig, z. B. NC007. */
export function objectAddress(type: BacnetObjectType, address: number): string {
  return `${type}${String(address).padStart(addressWidth(type), "0")}`;
}

/** Felder, in denen Vorlagen Platzhalter `???` enthalten: Alarm/Definition (Spalte AN) und Bemerkung (Spalte AT). */
export const PLACEHOLDER_FIELDS = ["alarmDefinition", "remark"] as const;
export type PlaceholderField = (typeof PLACEHOLDER_FIELDS)[number];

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
    const alarmDefinition =
      templateObject.alarmDefinition === undefined
        ? undefined
        : fillPlaceholders(templateObject.alarmDefinition, values.alarmDefinition ?? []);
    const remark =
      templateObject.remark === undefined
        ? undefined
        : fillPlaceholders(templateObject.remark, values.remark ?? []);
    for (const [field, text] of [
      ["alarmDefinition", alarmDefinition],
      ["remark", remark],
    ] as const) {
      if (text !== undefined && countPlaceholders(text) > 0) {
        openPlaceholders.push({ address, field, open: countPlaceholders(text), text });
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
      alarmDefinition,
      refObject: templateObject.refObject,
      hwPoints: templateObject.hwPoints,
      gmsVisible: templateObject.gmsVisible,
      unit: templateObject.unit,
      remark,
      responsibility: templateObject.responsibility,
      origin: "template",
    });
  }
  return ok({ fieldDeviceName: fieldDeviceName.value, objects, openPlaceholders });
}
