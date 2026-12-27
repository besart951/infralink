import type { Member } from "./access.ts";
import { projectRole } from "./access.ts";
import { canonicalSystemPart, isRoomOrZone } from "./b4.ts";
import type { DescriptionError } from "./description.ts";
import { composeDescription, resolveTextIndividual } from "./description.ts";
import type { OverridableField } from "./deviation.ts";
import { OVERRIDABLE_FIELDS } from "./deviation.ts";
import type {
  BacnetObject,
  ObjectDataTemplate,
  PlaceholderField,
  PlaceholderValues,
} from "./model.ts";
import { PLACEHOLDER_FIELDS } from "./model.ts";
import type { FieldDeviceNameParts, NameError, NamingScheme } from "./naming.ts";
import { buildFieldDeviceName, buildObjectName, FZAG_NAMING_SCHEME } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { CabinetAssignment } from "./structure-access.ts";
import type { OpenPlaceholder } from "./template.ts";
import { countPlaceholders, expandFieldDevice, objectAddress } from "./template.ts";
import type { BacnetObjectType, HwPointCounts, Responsibility, Role } from "./values.ts";
import { addressWidth, totalHwPoints, sameHwPoints } from "./values.ts";
import type { EditScope } from "./workflow.ts";

/**
 * Feldgeräte anlegen und bearbeiten (Pflichtenheft 4.5): passende Vorlagen, Description-Text aus B4, Objekte aus
 * Vorlage plus Änderungen am Gerät materialisieren, Überschreibungen erkennen.
 */

/** FA-510: Neue Betriebsmittelkennzeichen nur für Objekte mit Hardwarepunkten. */
export function supportsObjectBmk(points: HwPointCounts): boolean {
  return totalHwPoints(points) > 0;
}

type ObjectBmk = { readonly hwPoints: HwPointCounts; readonly bmk?: string | null | undefined };
export function validObjectBmk(next: ObjectBmk, previous: ObjectBmk | undefined): boolean {
  return (
    !next.bmk ||
    supportsObjectBmk(next.hwPoints) ||
    (previous !== undefined && !supportsObjectBmk(previous.hwPoints) && previous.bmk === next.bmk)
  );
}

type PatternTemplate = {
  readonly pattern: string;
  readonly systemPart: string;
  readonly apparatus: string;
};

/** Platzhalter «Anlageteil allgemein» in Vorlagenmustern, z. B. AaaPueNN für jede Pumpe. */
const ANY_SYSTEM_PART = "Aaa";

/** Rangfolge eines Vorlagen-Anlageteils für ein Gerät; `undefined`: passt nicht. */
function systemPartRank(templatePart: string, devicePart: string): number | undefined {
  if (templatePart === devicePart) {
    return 0;
  }
  if (isRoomOrZone(devicePart)) {
    const letter = devicePart.slice(0, 1);
    if (templatePart === canonicalSystemPart(devicePart) || templatePart === `${letter}NN`) {
      return 1;
    }
  }
  return templatePart === ANY_SYSTEM_PART ? 2 : undefined;
}

/**
 * Vorlagen für Anlageteil + Apparat (FA-501): zuerst genau passende (SekVtlNN), dann für Räume und Zonen RNN/ZNN,
 * zuletzt die allgemeinen «Aaa» (AaaVtlNN). Varianten wie AaaVtl02 erscheinen nach dem Grundmuster.
 */
function variantRank(pattern: string): number {
  return pattern.endsWith("NN") ? 0 : 1;
}

export function templateCandidates<T extends PatternTemplate>(
  templates: ReadonlyArray<T>,
  systemPart: string,
  apparatus: string,
): ReadonlyArray<T> {
  return (
    templates
      .flatMap((template) => {
        const rank =
          template.apparatus === apparatus
            ? systemPartRank(template.systemPart, systemPart)
            : undefined;
        return rank === undefined ? [] : [{ template, rank }];
      })
      // Die allgemeine Vorlage «…NN» vor Varianten wie AaaVtl01, sonst nach Muster.
      .toSorted(
        (left, right) =>
          left.rank - right.rank ||
          variantRank(left.template.pattern) - variantRank(right.template.pattern) ||
          left.template.pattern.localeCompare(right.template.pattern),
      )
      .map((entry) => entry.template)
  );
}

type Designation = { readonly code: string; readonly name: string };

/**
 * Bezeichnung eines Kürzels aus B4, z. B. Vtl = «Ventil». Räume und Zonen stehen in B4 als R01 oder RNN
 * (Pflichtenheft 5); ohne Eintrag bleibt das Kürzel.
 */
export function designationName(list: ReadonlyArray<Designation>, code: string): string {
  const generic = isRoomOrZone(code) ? `${code.charAt(0)}NN` : code;
  return (
    list.find((entry) => entry.code === code)?.name ??
    list.find((entry) => entry.code === canonicalSystemPart(code))?.name ??
    list.find((entry) => entry.code === generic)?.name ??
    code
  );
}

/** Text Anlageteil + Apparat aus B4 «Bezeichnung», z. B. R03 + Vtl = «Raum Ventil» (Description, Kapitel 3.4). */
export function designationText(
  systemParts: ReadonlyArray<Designation>,
  apparatus: ReadonlyArray<Designation>,
  systemPart: string,
  apparatusCode: string,
): string {
  const part = canonicalSystemPart(systemPart);
  const partName = systemParts.find((entry) => entry.code === part)?.name ?? systemPart;
  const apparatusName =
    apparatus.find((entry) => entry.code === apparatusCode)?.name ?? apparatusCode;
  return `${partName} ${apparatusName}`;
}

/**
 * Apparate aus B3, ergänzt um den Apparat einer Projektvorlage ohne Basis, falls B3 ihn noch nicht kennt: Ein
 * neuer Apparat aus dem B5-Import heisst bis zum Entscheid über den B4-Antrag wie seine Projektvorlage (FA-411).
 */
export function withTemplateApparatus(
  apparatus: ReadonlyArray<Designation>,
  template: { readonly apparatus: string; readonly apparatusName?: string } | undefined,
): ReadonlyArray<Designation> {
  const name = template?.apparatusName?.trim() ?? "";
  return template === undefined ||
    name === "" ||
    apparatus.some((entry) => entry.code === template.apparatus)
    ? apparatus
    : [...apparatus, { code: template.apparatus, name }];
}

/** Eigene Bezeichnung eines Feldgeräts aus einer importierten Datei; `null` heisst B3 (Pflichtenheft 6.2). */
export type DeviceDesignation = {
  readonly systemPart: string;
  readonly apparatus: string;
  readonly systemPartText: string | null;
  readonly apparatusText: string | null;
};

/**
 * Text Anlageteil + Apparat eines Feldgeräts: die Bezeichnung aus der importierten Datei, sonst B3, sonst der
 * Apparatname einer Projektvorlage ohne Basis (FA-411), sonst der Code (Pflichtenheft 6.2, T-03).
 */
export function deviceDesignationText(
  systemParts: ReadonlyArray<Designation>,
  apparatus: ReadonlyArray<Designation>,
  device: DeviceDesignation,
  template: { readonly apparatus: string; readonly apparatusName?: string } | undefined,
): string {
  const part =
    device.systemPartText ??
    systemParts.find((entry) => entry.code === canonicalSystemPart(device.systemPart))?.name ??
    device.systemPart;
  const name =
    device.apparatusText ??
    withTemplateApparatus(apparatus, template).find((entry) => entry.code === device.apparatus)
      ?.name ??
    device.apparatus;
  return `${part} ${name}`;
}

/** Bearbeitbare Werte eines Objekts; nicht genannte Felder kommen aus der Vorlage bzw. dem gespeicherten Stand. */
export type ObjectValues = {
  readonly designation?: BacnetObject["designation"];
  readonly stateSource?: BacnetObject["stateSource"];
  readonly textFix?: string;
  /** `null`: wie das Feldgerät (FA-505). */
  readonly textIndividual?: string | null;
  readonly stateText?: string | null;
  readonly notificationClass?: number | null;
  readonly alarmDefinition?: string | null;
  readonly gmsVisible?: boolean;
  readonly refObject?: string | null;
  readonly hwPoints?: HwPointCounts;
  readonly unit?: string | null;
  readonly remark?: string | null;
  readonly bmk?: string | null;
  readonly responsibility?: Responsibility;
  readonly instanceNumber?: number | null;
  readonly size?: string | null;
};

/** Eigenes Objekt ausserhalb der Vorlage (FA-507). */
export type CustomObjectValues = ObjectValues & {
  readonly type: BacnetObjectType;
  readonly address: number;
};

export type DeviceInput = {
  readonly template: ObjectDataTemplate;
  readonly name: FieldDeviceNameParts;
  readonly systemPartApparatusText: string;
  readonly textIndividual?: string;
  readonly enabledOptionals: ReadonlySet<string>;
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
  /** Werte der Vorlagenobjekte pro Adresse, z. B. «AO01». */
  readonly objectValues: Readonly<Record<string, ObjectValues>>;
  readonly customObjects: ReadonlyArray<CustomObjectValues>;
};

/** Materialisiertes Objekt mit den Feldern, die von der Vorlage abweichen (FA-506, PR-18). */
export type MaterializedObject = BacnetObject & {
  readonly overrides: ReadonlyArray<OverridableField>;
};

export type MaterializedDevice = {
  readonly fieldDeviceName: string;
  readonly objects: ReadonlyArray<MaterializedObject>;
  readonly openPlaceholders: ReadonlyArray<OpenPlaceholder>;
};

export type DeviceError =
  | ((NameError | DescriptionError) & { readonly address?: string })
  | { readonly code: "PR-12"; readonly address: string }
  | { readonly code: "ADDRESS"; readonly address: string };

function optional<T>(value: T | null | undefined): T | undefined {
  return value === null ? undefined : value;
}

/** Wert aus den Änderungen, sonst aus der Vorlage; `null` löscht bewusst. */
function pick<T>(edit: T | null | undefined, fallback: T | undefined): T | undefined {
  return edit === undefined ? fallback : optional(edit);
}

function openOf(address: string, object: BacnetObject): ReadonlyArray<OpenPlaceholder> {
  return PLACEHOLDER_FIELDS.flatMap((field: PlaceholderField) => {
    const text = object[field];
    const open = text === undefined ? 0 : countPlaceholders(text);
    return text === undefined || open === 0 ? [] : [{ address, field, open, text }];
  });
}

/**
 * Objekte eines Feldgeräts aus Vorlage, Geräteangaben und Änderungen (FA-503 bis FA-511). Name und Description
 * werden immer neu gebildet; Überschreibungen sind die Felder, die vom Vorlagenwert abweichen.
 */
export function materializeDevice(
  input: DeviceInput,
  scheme: NamingScheme = FZAG_NAMING_SCHEME,
): Result<MaterializedDevice, DeviceError> {
  const expanded = expandFieldDevice(
    {
      template: input.template,
      name: input.name,
      systemPartApparatusText: input.systemPartApparatusText,
      textIndividual: input.textIndividual,
      enabledOptionals: input.enabledOptionals,
      placeholderValues: input.placeholderValues,
    },
    scheme,
  );
  if (!expanded.ok) {
    return expanded;
  }
  const objects: Array<MaterializedObject> = [];
  const open: Array<OpenPlaceholder> = [];
  const seen = new Set<string>();
  const build = (
    base: BacnetObject,
    edit: ObjectValues,
    origin: "template" | "custom",
  ): Result<MaterializedObject, DeviceError> => {
    const address = objectAddress(base.type, base.address);
    if (seen.has(address)) {
      return err({ code: "PR-12", address });
    }
    seen.add(address);
    const textIndividual =
      edit.textIndividual === undefined || edit.textIndividual === null
        ? input.textIndividual
        : edit.textIndividual;
    const textFix = edit.textFix ?? base.textFix;
    const description = composeDescription({
      systemPartApparatusText: edit.designation?.prefix ?? input.systemPartApparatusText,
      textIndividual: resolveTextIndividual(input.textIndividual, textIndividual),
      textFix,
    });
    if (!description.ok) {
      return err({ ...description.error, address });
    }
    const objectName = buildObjectName(
      { ...input.name, objectType: base.type, address: base.address },
      scheme,
    );
    if (!objectName.ok) {
      return err({ ...objectName.error, address });
    }
    const object: BacnetObject = {
      designation: edit.designation,
      stateSource: edit.stateSource,
      type: base.type,
      address: base.address,
      objectName: objectName.value,
      description: description.value,
      textFix,
      textIndividual,
      stateText: pick(edit.stateText, base.stateText),
      notificationClass: pick(edit.notificationClass, base.notificationClass),
      alarmDefinition: pick(edit.alarmDefinition, base.alarmDefinition),
      refObject: pick(edit.refObject, base.refObject),
      hwPoints: edit.hwPoints ?? base.hwPoints,
      gmsVisible: edit.gmsVisible ?? base.gmsVisible,
      bmk: pick(edit.bmk, base.bmk),
      unit: pick(edit.unit, base.unit),
      remark: pick(edit.remark, base.remark),
      instanceNumber: pick(edit.instanceNumber, base.instanceNumber),
      size: pick(edit.size, base.size),
      responsibility: edit.responsibility ?? base.responsibility,
      origin,
    };
    const overrides =
      origin === "custom"
        ? []
        : OVERRIDABLE_FIELDS.filter((field) => object[field] !== base[field]);
    return ok({ ...object, overrides });
  };
  for (const base of expanded.value.objects) {
    const address = objectAddress(base.type, base.address);
    const built = build(base, input.objectValues[address] ?? {}, "template");
    if (!built.ok) {
      return built;
    }
    objects.push(built.value);
    open.push(...openOf(address, built.value));
  }
  for (const custom of input.customObjects) {
    if (
      !Number.isInteger(custom.address) ||
      custom.address < 1 ||
      custom.address > (addressWidth(custom.type) === 3 ? 999 : 99)
    ) {
      return err({ code: "ADDRESS", address: `${custom.type}${custom.address}` });
    }
    const base: BacnetObject = {
      type: custom.type,
      address: custom.address,
      objectName: "",
      description: "",
      textFix: custom.textFix ?? "",
      hwPoints: {},
      gmsVisible: true,
      responsibility: "P",
      origin: "custom",
    };
    const built = build(base, custom, "custom");
    if (!built.ok) {
      return built;
    }
    objects.push(built.value);
    open.push(...openOf(objectAddress(custom.type, custom.address), built.value));
  }
  return ok({ fieldDeviceName: expanded.value.fieldDeviceName, objects, openPlaceholders: open });
}

/**
 * Gespeicherte Objekte zurück in Änderungen übersetzen: was von der Vorlage abweicht, bleibt beim Neuaufbau
 * erhalten, z. B. nach Ändern der Position oder des Text-Individuell (FA-505, FA-512).
 */
export function valuesOf(
  object: BacnetObject,
  deviceTextIndividual: string | undefined,
): ObjectValues {
  return {
    designation: object.designation,
    stateSource: object.stateSource,
    textFix: object.textFix,
    textIndividual:
      object.textIndividual === deviceTextIndividual ? null : (object.textIndividual ?? null),
    stateText: object.stateText ?? null,
    notificationClass: object.notificationClass ?? null,
    alarmDefinition: object.alarmDefinition ?? null,
    gmsVisible: object.gmsVisible,
    refObject: object.refObject ?? null,
    hwPoints: object.hwPoints,
    unit: object.unit ?? null,
    remark: object.remark ?? null,
    bmk: object.bmk ?? null,
    responsibility: object.responsibility,
    instanceNumber: object.instanceNumber ?? null,
    size: object.size ?? null,
  };
}

/** Feldgerätename ohne Objekt, z. B. B015_228_2111_BAA_R03Vtl14; Fehler wie beim Materialisieren (PR-02). */
export function fieldDeviceName(
  parts: FieldDeviceNameParts,
  scheme: NamingScheme = FZAG_NAMING_SCHEME,
): Result<string, NameError> {
  return buildFieldDeviceName(parts, scheme);
}

/** Bereich, den eine Objektänderung berührt: P- oder U-Objekt (Pflichtenheft 2.3). */
export function objectScope(responsibility: Responsibility): EditScope {
  return responsibility === "U" ? "u-object" : "p-object";
}

/**
 * Rolle eines Kontos an einem Schaltschrank: Bauherr mandantenweit, sonst aus der Zuweisung zu einem offenen
 * Projekt, das den Schrank enthält (FA-104). `undefined`: keine Rechte.
 */
export function cabinetRole(
  member: Member,
  assignments: ReadonlyArray<CabinetAssignment>,
): Role | undefined {
  const tenantWide = projectRole(member, undefined);
  if (tenantWide !== undefined) {
    return tenantWide;
  }
  const open = assignments.find(
    (assignment) => assignment.projectStatus === "open" && assignment.access !== undefined,
  );
  return open === undefined ? undefined : projectRole(member, open.access);
}

/** Geräteangaben, deren Änderung den Bereich bestimmt (Pflichtenheft 2.3). */
export type DeviceState = {
  readonly plantId: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
  readonly roomNumber: string | undefined;
  readonly textIndividual: string | undefined;
  readonly responsibility: Responsibility;
  readonly enabledOptionals: ReadonlyArray<string>;
  readonly bmk: string | undefined;
  readonly placeholderValues: Readonly<Record<string, PlaceholderValues>>;
  readonly specification: Readonly<Record<string, string | undefined>>;
};

/** Ausführungsdaten am Objekt: BMK, Bemerkung, Instanznummer (EditScope «execution-data»). */
const EXECUTION_FIELDS = ["bmk", "remark", "instanceNumber", "size"] as const;

// FA-104: PostgreSQL (jsonb) und die Eingabeprüfung können Felder unterschiedlich
// anordnen. Listen wie High_Limit und Low_Limit bleiben dagegen positionsabhängig.
type FieldRecord = { readonly [key: string]: FieldValue };
type FieldValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | ReadonlyArray<FieldValue>
  | FieldRecord;

function isFieldRecord(value: FieldValue): value is FieldRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function orderedKeys(_key: string, value: FieldValue): FieldValue {
  return isFieldRecord(value)
    ? Object.fromEntries(
        Object.keys(value)
          .toSorted()
          .map((key) => [key, value[key]]),
      )
    : value;
}

function sameJson(left: FieldValue, right: FieldValue): boolean {
  if ((left ?? null) === (right ?? null)) {
    return true;
  }
  return (
    typeof left === "object" &&
    typeof right === "object" &&
    JSON.stringify(left, orderedKeys) === JSON.stringify(right, orderedKeys)
  );
}

/**
 * Welche Bereiche eine Änderung am Feldgerät berührt: Struktur (Position, Optionen, eigene Objekte, Texte),
 * P- bzw. U-Objekte (Objektfelder nach Zuständigkeit) und Ausführungsdaten (Spezifikation, BMK, Bemerkungen,
 * Platzhalterwerte). Der Server prüft jeden Bereich mit `canEdit` (FA-104, T-07).
 */
function ownText(value: string | undefined, device: string | undefined): string | undefined {
  return value === undefined || value === device ? undefined : value;
}

function overridden(object: BacnetObject, field: OverridableField): boolean {
  return (
    "overrides" in object && Array.isArray(object.overrides) && object.overrides.includes(field)
  );
}

export function editScopesOf(
  before: DeviceState,
  after: DeviceState,
  beforeObjects: ReadonlyArray<BacnetObject>,
  afterObjects: ReadonlyArray<BacnetObject>,
): ReadonlySet<EditScope> {
  const scopes = new Set<EditScope>();
  const structural =
    before.plantId !== after.plantId ||
    before.systemPart !== after.systemPart ||
    before.apparatus !== after.apparatus ||
    before.position !== after.position ||
    (before.roomNumber ?? "") !== (after.roomNumber ?? "") ||
    (before.textIndividual ?? "") !== (after.textIndividual ?? "") ||
    before.responsibility !== after.responsibility ||
    !sameJson([...before.enabledOptionals].toSorted(), [...after.enabledOptionals].toSorted());
  if (structural) {
    scopes.add("structure");
  }
  if (
    (before.bmk ?? "") !== (after.bmk ?? "") ||
    !sameJson(before.placeholderValues, after.placeholderValues) ||
    !sameJson(before.specification, after.specification)
  ) {
    scopes.add("execution-data");
  }
  const old = new Map(
    beforeObjects.map((object) => [objectAddress(object.type, object.address), object]),
  );
  const next = new Set(afterObjects.map((object) => objectAddress(object.type, object.address)));
  for (const object of afterObjects) {
    const previous = old.get(objectAddress(object.type, object.address));
    if (previous === undefined) {
      // Neues eigenes Objekt; neue Vorlagenobjekte kommen nur über Optionen (Struktur, oben).
      scopes.add(object.origin === "custom" ? "structure" : objectScope(object.responsibility));
      continue;
    }
    if (EXECUTION_FIELDS.some((field) => !sameJson(previous[field], object[field]))) {
      scopes.add("execution-data");
    }
    const changed = [
      "textFix",
      "textIndividual",
      "stateText",
      "stateSource",
      "notificationClass",
      "alarmDefinition",
      "refObject",
      "unit",
      "gmsVisible",
      "responsibility",
    ] as const;
    // Platzhalterwerte (FA-508) sind Ausführungsdaten: eine Alarmdefinition, die sich nur durch ausgefüllte «???»
    // ändert und nicht überschrieben ist, zählt nicht als Objektänderung (Pflichtenheft 2.3, Unternehmer Phase 5).
    const address = objectAddress(object.type, object.address);
    const filledOnly =
      !sameJson(before.placeholderValues[address], after.placeholderValues[address]) &&
      !overridden(object, "alarmDefinition") &&
      !overridden(previous, "alarmDefinition");
    // Eigener Text-Individuell am Objekt (FA-505) ist eine Objektänderung; der des Geräts folgt dem Gerät.
    if (
      ownText(previous.textIndividual, before.textIndividual) !==
      ownText(object.textIndividual, after.textIndividual)
    ) {
      scopes.add(objectScope(previous.responsibility));
    }
    // Text-Individuell und Description folgen dem Gerät; nur eigene Abweichungen zählen als Objektänderung.
    if (
      overridden(previous, "alarmDefinition") !== overridden(object, "alarmDefinition") ||
      !sameHwPoints(previous.hwPoints, object.hwPoints) ||
      changed.some(
        (field) =>
          field !== "textIndividual" &&
          !(field === "alarmDefinition" && filledOnly) &&
          !sameJson(previous[field], object[field]),
      )
    ) {
      scopes.add(objectScope(previous.responsibility));
      if (object.responsibility !== previous.responsibility) {
        scopes.add(objectScope(object.responsibility));
      }
    }
  }
  for (const object of beforeObjects) {
    if (object.origin === "custom" && !next.has(objectAddress(object.type, object.address))) {
      scopes.add("structure");
    }
  }
  return scopes;
}

/**
 * Was ein Vorlagen-Update vom bisherigen Objekt behält: jedes Feld, das am Gerät vom alten Vorlagenwert abweicht
 * (Überschreibungen, Einheit, HW-Punkte, BMK, Bemerkung …). Alles andere kommt aus der neuen Vorlage (FA-405).
 */
export function changedValues(
  stored: BacnetObject,
  previousTemplate: BacnetObject,
  deviceTextIndividual: string | undefined,
): ObjectValues {
  const now = valuesOf(stored, deviceTextIndividual);
  const before = valuesOf(previousTemplate, deviceTextIndividual);
  const differs = (field: keyof ObjectValues) => !sameJson(now[field], before[field]);
  // `undefined` heisst «aus der Vorlage» (materializeDevice).
  return {
    designation: now.designation,
    stateSource: now.stateSource,
    textFix: differs("textFix") ? now.textFix : undefined,
    textIndividual: differs("textIndividual") ? now.textIndividual : undefined,
    stateText: differs("stateText") ? now.stateText : undefined,
    notificationClass: differs("notificationClass") ? now.notificationClass : undefined,
    alarmDefinition: differs("alarmDefinition") ? now.alarmDefinition : undefined,
    gmsVisible: differs("gmsVisible") ? now.gmsVisible : undefined,
    refObject: differs("refObject") ? now.refObject : undefined,
    hwPoints: sameHwPoints(stored.hwPoints, previousTemplate.hwPoints)
      ? undefined
      : stored.hwPoints,
    unit: differs("unit") ? now.unit : undefined,
    remark: differs("remark") ? now.remark : undefined,
    bmk: differs("bmk") ? now.bmk : undefined,
    responsibility: differs("responsibility") ? now.responsibility : undefined,
    instanceNumber: differs("instanceNumber") ? now.instanceNumber : undefined,
    size: differs("size") ? now.size : undefined,
  };
}

/** Auch bei eigenen Objekten bleibt die importierte Bezeichnung serverseitig erhalten (T-03). */
export function normalizeCustomTexts(
  values: ReadonlyArray<CustomObjectValues>,
  stored: ReadonlyArray<BacnetObject>,
): ReadonlyArray<CustomObjectValues> {
  const byAddress = new Map<string, BacnetObject>();
  for (const object of stored) {
    if (object.origin === "custom") {
      byAddress.set(objectAddress(object.type, object.address), object);
    }
  }
  return values.map((entry) => {
    const previous = byAddress.get(objectAddress(entry.type, entry.address));
    if (!previous) {
      return entry;
    }
    return {
      ...entry,
      designation: previous.designation,
      stateSource: entry.stateSource ?? previous.stateSource,
      stateText: entry.stateText === undefined ? previous.stateText : entry.stateText,
      textFix: entry.textFix ?? previous.textFix,
      textIndividual:
        entry.textIndividual === undefined ? previous.textIndividual : entry.textIndividual,
    };
  });
}

/** Gespeichertes Objekt mit seinen Abweichungen, wie es die Datenbank liefert. */
export type StoredObject = BacnetObject & { readonly overrides: ReadonlyArray<OverridableField> };

/**
 * Bereinigt die gesendeten Objektwerte gegen den gespeicherten Stand (FA-505, FA-508). Ein Client sendet den ganzen
 * Stand zurück; ein unveränderter Wert, der nicht überschrieben war, kommt wieder aus der Vorlage, damit
 * ausgefüllte Platzhalter und ein neuer Text-Individuell des Geräts wirken und nicht als Abweichung hängen bleiben.
 */
export function normalizeObjectValues(
  values: Readonly<Record<string, ObjectValues>>,
  stored: ReadonlyArray<StoredObject>,
  storedDeviceTextIndividual: string | undefined,
): ReadonlyMap<string, ObjectValues> {
  const byAddress = new Map(
    stored.map((object) => [objectAddress(object.type, object.address), object]),
  );
  const result = new Map<string, ObjectValues>();
  for (const [address, object] of byAddress) {
    if (
      object.origin === "template" &&
      (object.stateSource !== undefined ||
        object.overrides.includes("stateText") ||
        object.designation !== undefined ||
        object.textIndividual !== storedDeviceTextIndividual ||
        object.overrides.includes("textFix"))
    ) {
      result.set(address, {
        designation: object.designation,
        stateSource: object.stateSource,
        textIndividual:
          object.textIndividual === storedDeviceTextIndividual ? undefined : object.textIndividual,
        stateText: object.overrides.includes("stateText") ? (object.stateText ?? null) : undefined,
        textFix: object.overrides.includes("textFix") ? object.textFix : undefined,
      });
    }
  }
  for (const [address, edit] of Object.entries(values)) {
    const previous = byAddress.get(address);
    if (previous === undefined || previous.origin !== "template") {
      result.set(address, edit);
      continue;
    }
    const unchanged = (field: OverridableField) =>
      !previous.overrides.includes(field) &&
      edit[field] !== undefined &&
      sameJson(edit[field] ?? null, previous[field] ?? null);
    const saved = result.get(address);
    const inherited =
      edit.textIndividual !== undefined &&
      (edit.textIndividual ?? undefined) === previous.textIndividual &&
      previous.textIndividual === storedDeviceTextIndividual;
    result.set(address, {
      ...edit,
      designation: previous.designation,
      stateSource: edit.stateSource ?? previous.stateSource,
      textFix: unchanged("textFix") ? undefined : (edit.textFix ?? saved?.textFix),
      textIndividual:
        edit.textIndividual === undefined
          ? saved?.textIndividual
          : inherited
            ? null
            : edit.textIndividual,
      stateText:
        edit.stateText === undefined
          ? saved?.stateText
          : unchanged("stateText")
            ? undefined
            : edit.stateText,
      notificationClass: unchanged("notificationClass") ? undefined : edit.notificationClass,
      alarmDefinition: unchanged("alarmDefinition") ? undefined : edit.alarmDefinition,
      gmsVisible: unchanged("gmsVisible") ? undefined : edit.gmsVisible,
    });
  }
  return result;
}
