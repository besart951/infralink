import { canonicalSystemPart, findB4Combination, isInvalidRoomCode } from "./b4.ts";
import type { B5Issue, B5Object, B5ReadController, B5ReadDevice, B5ReadObject } from "./b5.ts";
import { b2ReferenceLookup, NO_STATE_TEXT, parseB5Iws, plantOfName } from "./b5.ts";
import type { CatalogTemplate, StateTextEntry } from "./catalog-import.ts";
import type { CustomObjectValues, DeviceInput, ObjectValues } from "./field-device.ts";
import { materializeDevice, templateCandidates } from "./field-device.ts";
import {
  MEDIA_PLANT_CODE,
  NO_SCHEMA_CABINET,
  normalizeVlan,
  parseCabinetNumber,
  validatePlantDigits,
} from "./formats.ts";
import type { B4Combination, IwsCode, TemplateObject } from "./model.ts";
import { templateObjectKey } from "./project-template.ts";
import { objectAddress } from "./template.ts";
import type { NamingScheme } from "./naming.ts";
import { buildDeviceName, formatGaDevice } from "./naming.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import type { HwPointCounts } from "./values.ts";
import { HW_POINTS } from "./values.ts";

/** FA-205, FA-209: Die beiden letzten Stellen unterscheiden das eigene Blatt und das konkrete Busgerät. */
export type B5GaDevice = {
  readonly controller: string;
  readonly bus: { readonly letter: string; readonly deviceTypeLetter: string } | undefined;
};

const B5_GA_ERRORS = { format: "format", unassigned: "unassigned" } as const;
type B5GaError = (typeof B5_GA_ERRORS)[keyof typeof B5_GA_ERRORS];

export function parseB5GaDevice(value: string): Result<B5GaDevice, B5GaError> {
  const controller = value.charAt(0);
  const letter = value.charAt(1);
  const deviceTypeLetter = value.slice(2);
  if (!formatGaDevice(controller, letter, deviceTypeLetter).ok) {
    return err(B5_GA_ERRORS.format);
  }
  if (letter === "A") {
    return deviceTypeLetter === "A"
      ? ok({ controller, bus: undefined })
      : err(B5_GA_ERRORS.unassigned);
  }
  return ok({ controller, bus: { letter, deviceTypeLetter } });
}

/** FA-207, FA-209. Alle Blätter einer SPS teilen ihre optionale VLAN-ID. */
export function b5ControllerVlans(
  sheets: ReadonlyArray<Pick<B5ReadController, "sheet" | "gaDevice" | "vlan">>,
  previous: ReadonlyMap<string, string | null>,
) {
  const values = new Map<string, string>();
  const blockers: Array<string> = [];
  for (const { sheet, gaDevice, vlan } of sheets) {
    const code = parseB5GaDevice(gaDevice);
    if (!code.ok) {
      continue;
    }
    const letter = code.value.controller;
    const stored = previous.get(letter);
    const result = normalizeVlan(vlan ?? null, stored);
    if (!result.ok) {
      blockers.push(`${sheet}: VLAN-ID muss eine ganze Zahl von 1 bis 4094 sein.`);
      continue;
    }
    if (result.value === null) {
      continue;
    }
    // «00042» und «42» sind dieselbe ID. Ein unveränderter Altwert behält
    // seine Schreibweise, auch wenn nur das Busblatt die kürzere Form enthält.
    const prior = normalizeVlan(stored ?? null);
    const value = stored && prior.ok && prior.value === result.value ? stored : result.value;
    const first = values.get(letter);
    if (first !== undefined && first !== value) {
      blockers.push(
        `${sheet}: widersprüchliche VLAN-IDs für Controller ${letter} (${first} und ${value}).`,
      );
      continue;
    }
    values.set(letter, value);
  }
  return { values, blockers };
}

/**
 * Plan für den Import bestehender B5-Dateien (Pflichtenheft 6.2, ADR 0007): Vorlage pro Feldgerät, Varianten als
 * Projektvorlagen (FA-409 bis FA-411), Werte der Objekte als Abweichungen, Befunde für den Prüfbericht. Reine
 * Fachlogik ohne Datenbank; den Abgleich mit InfraLink und das Schreiben macht der Server.
 */

/** Katalog des Projekts und vorhandene Projektvorlagen, gegen die geplant wird. */
export type B5ImportCatalog = {
  /** FA-202: Beim Abgleich zählt die bereits bestätigte Schranknummer der Anlagedatenbank. */
  readonly confirmedCabinet?: boolean;
  readonly scheme?: NamingScheme;
  readonly templates: ReadonlyArray<CatalogTemplate>;
  readonly stateTexts: ReadonlyArray<StateTextEntry>;
  readonly combinations: ReadonlyArray<B4Combination>;
  /** Bezeichnungen aus B3; weicht die Datei ab, behält das Gerät ihre Bezeichnung (6.2, T-03). */
  readonly systemParts: ReadonlyArray<{ readonly code: string; readonly name: string }>;
  readonly apparatus: ReadonlyArray<{ readonly code: string; readonly name: string }>;
  /** Projektvorlagen des Projekts; gleiche Objektmengen werden wiederverwendet (FA-410). */
  readonly projectTemplates: ReadonlyArray<{
    readonly id: string;
    readonly pattern: string;
    readonly variant: number;
    readonly objects: ReadonlyArray<TemplateObject>;
  }>;
};

/** Vorlage eines importierten Feldgeräts. */
export type B5TemplateChoice =
  | { readonly kind: "catalog"; readonly pattern: string }
  | { readonly kind: "variant"; readonly key: string };

export type B5PlannedDevice = {
  readonly device: B5ReadDevice;
  readonly targetDeviceName: string;
  /** Zuordnung je Quellzeile vor dem Zusammenfassen der Werte nach Adresse (T-03). */
  readonly nameCollision: boolean;
  readonly objectNames: ReadonlyArray<{
    readonly row: number;
    readonly source: string;
    readonly target: string;
  }>;
  readonly sheet: string;
  readonly gaDevice: string;
  readonly template: B5TemplateChoice;
  readonly enabledOptionals: ReadonlyArray<string>;
  /** Text vor dem Text-Fix in der Description, wie in der Datei (z. B. «Aussen Temperatur»). */
  readonly systemPartApparatusText: string;
  /** Werte, die von der Vorlage abweichen, pro Adresse (PR-18). */
  readonly objectValues: Readonly<Record<string, ObjectValues>>;
  /** Anlageteil + Apparat sind in B4 für den Anlageart-Bereich bekannt (PR-06). */
  readonly b4Known: boolean;
  /** Bezeichnung aus der Datei, wo sie von B3 abweicht; sonst `null` (Pflichtenheft 6.2, T-03). */
  readonly systemPartText: string | null;
  readonly apparatusText: string | null;
};

/** Projektvorlage, die der Import anlegt oder wiederverwendet (FA-409 bis FA-411). */
export type B5PlannedVariant = {
  readonly key: string;
  readonly pattern: string;
  /** Katalogvorlage als Basis; leer bei einem neuen Apparat (FA-411). */
  readonly base: CatalogTemplate | undefined;
  readonly title: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: string;
  readonly category: string;
  readonly objects: ReadonlyArray<TemplateObject>;
  readonly devices: ReadonlyArray<string>;
  /** Vorhandene Projektvorlage mit denselben Objekten. */
  readonly existingId: string | undefined;
  /** B4-Antrag für einen neuen Apparat: Anlage, Anlageteil (kanonisch), Apparat. */
  readonly b4Request:
    | { readonly plantCode: number; readonly systemPart: string; readonly apparatus: string }
    | undefined;
};

export type B5ImportPlan = {
  readonly b4: {
    readonly unknownRows: number;
    readonly unknownDevices: number;
    readonly missingPlant: number;
  };
  readonly devices: ReadonlyArray<B5PlannedDevice>;
  readonly variants: ReadonlyArray<B5PlannedVariant>;
  readonly issues: ReadonlyArray<B5Issue>;
  readonly blockers: ReadonlyArray<string>;
};

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

/** HW-Punkte als Text; 0 und fehlend gelten als gleich (PR-20). */
export function hwPointsText(points: HwPointCounts): string {
  return HW_POINTS.map((point) => `${point} ${points[point] ?? 0}`).join(", ");
}

/** Zwei Werte unterscheiden sich; leer und fehlend gelten als gleich. */
function differs<T>(file: T | undefined, own: T | undefined): boolean {
  return JSON.stringify(file ?? null) !== JSON.stringify(own ?? null);
}

/**
 * Anlageteil- und Apparattext, wie ihn die Description der Objekte in der Datei verwendet: der Teil vor dem
 * Text-Individuell und Text-Fix. Die Spalten N/O können davon abweichen (z. B. «Klappe (Multistate)»); massgebend ist die Description.
 */
export function deviceDescriptionText(device: B5ReadDevice): string {
  // Bei eigenen Objektbezeichnungen darf auch eine Mehrheit abweichender
  // Objekte die Gerätezeile nicht umbenennen. Ohne Q bleibt der Rückschluss aus C nötig.
  if (
    device.systemPartText &&
    device.apparatusText &&
    device.objects.some((object) => object.designation !== undefined)
  ) {
    return `${device.systemPartText} ${device.apparatusText}`;
  }
  const counts = new Map<string, number>();
  for (const object of device.objects) {
    const individual = object.textIndividual === "" ? device.textIndividual : object.textIndividual;
    const suffixes = [` ${individual} ${object.textFix}`, ` ${object.textFix}`];
    const suffix = suffixes.find(
      (entry) => object.textFix !== "" && object.description.endsWith(entry),
    );
    if (suffix !== undefined) {
      const prefix = object.description.slice(0, -suffix.length);
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
  }
  const [best] = [...counts.entries()].toSorted((left, right) => right[1] - left[1]);
  return best?.[0] ?? `${device.systemPartText} ${device.apparatusText}`.trim();
}

/** Objekt der Datei als Vorlagenobjekt, z. B. für ein Objekt, das die Katalogvorlage nicht kennt. */
export function templateObjectOf(object: B5ReadObject): TemplateObject {
  const value: Mutable<TemplateObject> = {
    type: object.type,
    address: object.address,
    textFix: object.textFix,
    hwPoints: object.hwPoints,
    gmsVisible: object.gmsVisible,
    optional: false,
    responsibility: object.responsibility,
  };
  if (object.stateText !== undefined) {
    value.stateText = object.stateText;
  }
  if (object.notificationClass !== undefined) {
    value.notificationClass = object.notificationClass;
  }
  if (object.alarmDefinition !== undefined) {
    value.alarmDefinition = object.alarmDefinition;
  }
  if (object.refObject !== undefined) {
    value.refObject = object.refObject;
  }
  if (object.unit !== undefined) {
    value.unit = object.unit;
  }
  if (object.remark !== undefined) {
    value.remark = object.remark;
  }
  return value;
}

function addressOf(object: { readonly type: TemplateObject["type"]; readonly address: number }) {
  return objectAddress(object.type, object.address);
}

type TemplateFit = {
  readonly template: CatalogTemplate;
  /** Pflichtobjekte der Vorlage, die in der Datei fehlen. */
  readonly removed: ReadonlyArray<string>;
  /** Objekte der Datei, die die Vorlage nicht kennt. */
  readonly added: ReadonlyArray<B5ReadObject>;
  readonly enabledOptionals: ReadonlyArray<string>;
};

/** Passendste Katalogvorlage: die wenigsten fehlenden und zusätzlichen Objekte (6.2). */
export function fitTemplate(
  device: B5ReadDevice,
  templates: ReadonlyArray<CatalogTemplate>,
): TemplateFit | undefined {
  const present = new Set(device.objects.map(addressOf));
  let best: (TemplateFit & { readonly score: number }) | undefined;
  for (const template of templateCandidates(templates, device.systemPart, device.apparatus)) {
    const known = new Set(template.objects.map(addressOf));
    const removed = template.objects
      .filter((object) => !object.optional && !present.has(addressOf(object)))
      .map(addressOf);
    const added = device.objects.filter((object) => !known.has(addressOf(object)));
    const enabledOptionals = template.objects
      .filter((object) => object.optional && present.has(addressOf(object)))
      .map(addressOf);
    const score = removed.length + added.length;
    if (best === undefined || score < best.score) {
      best = { template, removed, added, enabledOptionals, score };
    }
  }
  return best;
}

/** Objekte einer Variante: Katalogobjekte ohne die entfernten, dazu die zusätzlichen aus der Datei. */
function variantObjects(fit: TemplateFit): ReadonlyArray<TemplateObject> {
  const removed = new Set(fit.removed);
  return [
    ...fit.template.objects.filter((object) => !removed.has(addressOf(object))),
    ...fit.added.map(templateObjectOf),
  ];
}

/**
 * Eine Variante pro Vorlage und Objektinhalt, nicht nur pro Objektadressen: Geräte mit gleichen Adressen, aber
 * anderen Texten, Einheiten oder HW-Punkten bei zusätzlichen Objekten erhalten eigene Varianten (Review B5-Import).
 */
function variantKey(pattern: string, objects: ReadonlyArray<TemplateObject>): string {
  return `${pattern}|${objects.map(templateObjectKey).toSorted().join("\n")}`;
}

type Names = {
  readonly iws: IwsCode;
  readonly buildingGroup: number;
  readonly gaDevice: string;
};

/** Bezeichnung eines importierten Geräts; `mismatch` nennt den Text, der nach dem Speichern gilt. */
type MatchedDesignation = {
  readonly systemPartText: string | null;
  readonly apparatusText: string | null;
  readonly mismatch: string | undefined;
};

/**
 * Die Description-Texte der Datei gelten auch nach späterem Speichern (6.2, T-03). Ergeben Anlageteil und Apparat
 * nicht den Text vor dem Text-Fix, wird der abweichende Teil aus diesem Text genommen; geht das nicht, meldet der
 * Import, welcher Text nach dem nächsten Speichern gilt.
 */
function matchDesignation(
  text: string,
  values: {
    readonly systemPartText: string | null;
    readonly apparatusText: string | null;
    readonly catalogSystemPart: string;
    readonly catalogApparatus: string;
  },
): MatchedDesignation {
  const part = values.systemPartText ?? values.catalogSystemPart;
  const name = values.apparatusText ?? values.catalogApparatus;
  const own = text.trim();
  if (own === "" || own === `${part} ${name}`) {
    return {
      systemPartText: values.systemPartText,
      apparatusText: values.apparatusText,
      mismatch: undefined,
    };
  }
  if (own.startsWith(`${part} `)) {
    const rest = own.slice(part.length + 1);
    return {
      systemPartText: values.systemPartText,
      apparatusText: rest === values.catalogApparatus ? null : rest,
      mismatch: undefined,
    };
  }
  if (own.endsWith(` ${name}`)) {
    const start = own.slice(0, own.length - name.length - 1);
    return {
      systemPartText: start === values.catalogSystemPart ? null : start,
      apparatusText: values.apparatusText,
      mismatch: undefined,
    };
  }
  return {
    systemPartText: values.systemPartText,
    apparatusText: values.apparatusText,
    mismatch: `${part} ${name}`,
  };
}

/** Bezeichnung aus der Datei, wenn sie von B3 abweicht; gleich oder leer heisst B3 (`null`). */
function ownText(
  text: string,
  designations: ReadonlyArray<{ readonly code: string; readonly name: string }>,
  code: string,
): string | null {
  const own = text.trim();
  const catalog = designations.find((entry) => entry.code === code)?.name;
  return own === "" || own === catalog ? null : own;
}

/** D und AO gemeinsam zur Auswahl stellen, auch wenn nur die gültige Nummer wechselt. */
export function b5StateLabel(
  text: string | undefined,
  source: ObjectValues["stateSource"],
  reference: ReturnType<typeof b2ReferenceLookup>,
): string {
  const d = text ?? (source?.blank?.text ? "(leer)" : NO_STATE_TEXT);
  const ao = reference(text, source?.reference) ?? (source?.blank?.reference ? "(leer)" : "-");
  return `${d} · AO ${ao}`;
}

function stateSource(object: B5Object): ObjectValues["stateSource"] {
  if (object.blankState === undefined && object.stateTextReference === undefined) {
    return undefined;
  }
  return { reference: object.stateTextReference, blank: object.blankState };
}

/**
 * Werte der Datei, die von der Vorlage abweichen: das Gerät wird aus der Vorlage gebaut und Objekt für Objekt mit
 * der Datei verglichen (FA-506, PR-18).
 */
function planObjectValues(
  template: CatalogTemplate,
  device: B5ReadDevice,
  names: Names,
  enabledOptionals: ReadonlyArray<string>,
  text: string,
  scheme: NamingScheme | undefined,
) {
  const input: Mutable<DeviceInput> = {
    template,
    name: {
      ...names,
      plant: device.plant,
      systemPart: device.systemPart,
      apparatus: device.apparatus,
      position: device.position,
    },
    systemPartApparatusText: text,
    enabledOptionals: new Set(enabledOptionals),
    placeholderValues: {},
    objectValues: {},
    customObjects: [],
  };
  if (device.textIndividual !== "") {
    input.textIndividual = device.textIndividual;
  }
  const built = materializeDevice(input, scheme);
  if (!built.ok) {
    return undefined;
  }
  const byAddress = new Map(built.value.objects.map((object) => [addressOf(object), object]));
  const values: Record<string, ObjectValues> = {};
  const objectNames = [];
  for (const object of device.objects) {
    const address = addressOf(object);
    const base = byAddress.get(address);
    if (base === undefined) {
      continue;
    }
    objectNames.push({ row: object.row, source: object.objectName, target: base.objectName });
    const change: Mutable<ObjectValues> = {};
    const designation = object.designation;
    if (
      designation !== undefined &&
      (designation.systemPartText !== device.systemPartText ||
        designation.apparatusText !== device.apparatusText ||
        designation.columnQ !== undefined ||
        designation.prefix !== text)
    ) {
      change.designation = designation;
    }
    if (differs(object.textFix, base.textFix)) {
      change.textFix = object.textFix;
    }
    if (object.textIndividual !== "" && differs(object.textIndividual, base.textIndividual)) {
      change.textIndividual = object.textIndividual;
    } else if (
      base.textIndividual !== undefined &&
      base.textIndividual !== "" &&
      object.textIndividual === "" &&
      object.description === `${designation?.prefix ?? text} ${object.textFix}`.trim()
    ) {
      // Die Description der Datei lässt den Text-Individuell des Geräts weg (z. B. «(Multistate)»).
      change.textIndividual = "";
    }
    const source = stateSource(object);
    if (source !== undefined) {
      change.stateSource = source;
    }
    if (differs(object.stateText, base.stateText)) {
      change.stateText = object.stateText ?? null;
    }
    if (differs(object.notificationClass, base.notificationClass)) {
      change.notificationClass = object.notificationClass ?? null;
    }
    if (differs(object.alarmDefinition, base.alarmDefinition)) {
      change.alarmDefinition = object.alarmDefinition ?? null;
    }
    if (object.gmsVisible !== base.gmsVisible) {
      change.gmsVisible = object.gmsVisible;
    }
    if (differs(object.refObject, base.refObject)) {
      change.refObject = object.refObject ?? null;
    }
    if (hwPointsText(object.hwPoints) !== hwPointsText(base.hwPoints)) {
      change.hwPoints = object.hwPoints;
    }
    if (differs(object.unit, base.unit)) {
      change.unit = object.unit ?? null;
    }
    if (differs(object.remark, base.remark)) {
      change.remark = object.remark ?? null;
    }
    if (object.bmk !== undefined) {
      change.bmk = object.bmk;
    }
    // Grösse gehört nur zum Objekt, nie zur Vorlage (Pflichtenheft 3.2).
    if (object.size !== undefined) {
      change.size = object.size;
    }
    if (object.responsibility !== base.responsibility) {
      change.responsibility = object.responsibility;
    }
    if (Object.keys(change).length > 0) {
      values[address] = change;
    }
  }
  return { values, objectNames, targetDeviceName: built.value.fieldDeviceName };
}

/**
 * Plan für alle Blätter einer Datei: Vorlage, Variante oder neuer Apparat pro Feldgerät, abweichende Werte,
 * B4-Befunde (PR-06). Gleiche Objektmengen teilen sich eine Variante (FA-410).
 */
export function planB5Import(
  controllers: ReadonlyArray<B5ReadController>,
  catalog: B5ImportCatalog,
  cabinet?: Pick<Names, "iws" | "buildingGroup">,
): B5ImportPlan {
  const reference = b2ReferenceLookup(catalog.stateTexts);
  const devices: Array<Omit<B5PlannedDevice, "nameCollision">> = [];
  const variants = new Map<string, B5PlannedVariant & { devices: Array<string> }>();
  const issues: Array<B5Issue> = [];
  const blockers: Array<string> = [];
  const b4 = { unknownRows: 0, unknownDevices: 0, missingPlant: 0 };
  const issue = (sheet: string, row: number, severity: B5Issue["severity"], message: string) =>
    issues.push({ sheet, row, severity, message });
  const firstIws = parseB5Iws(controllers[0]?.iws ?? "");
  for (const controller of controllers) {
    const { sheet, iwsRow = 15 } = controller;
    const block = (row: number, message: string) => {
      issue(sheet, row, "error", message);
      blockers.push(`${sheet} Zeile ${row} ${message}`);
    };
    const iws = parseB5Iws(controller.iws);
    if (iws === undefined) {
      block(iwsRow, `IWS-Code «${controller.iws}» ist ungültig (PR-02).`);
      continue;
    }
    if (firstIws && (iws.letter !== firstIws.letter || iws.number !== firstIws.number)) {
      block(iwsRow, `IWS-Code «${controller.iws}» weicht vom ersten Blatt ab (PR-02).`);
    }
    // FA-205/209: Identität gegen den Dateikopf prüfen. Die Zielzuordnung kann inzwischen korrigiert sein.
    const source = parseCabinetNumber(controller.cabinetNumber);
    if (source.ok) {
      const { buildingGroup, firstPlant, suffix } = source.value;
      const invalidNumber =
        firstPlant === MEDIA_PLANT_CODE && suffix === 0
          ? "Medienschränke in C3 brauchen einen Zusatz von .01 bis .99 (PR-09)."
          : firstPlant !== NO_SCHEMA_CABINET && !validatePlantDigits(buildingGroup, firstPlant).ok
            ? "Anlagenummer in C3 enthält eine unzulässige Null (PR-08)."
            : undefined;
      if (invalidNumber) {
        if (catalog.confirmedCabinet) {
          issue(sheet, 3, "warning", invalidNumber + " Bestätigte Schranknummer bleibt erhalten.");
        } else {
          block(3, invalidNumber);
        }
      }
      if (controller.buildingGroup !== buildingGroup) {
        block(iwsRow + 1, `Gebäudegruppe ${controller.buildingGroup} passt nicht zu C3 (PR-02).`);
      }
      if (controller.firstPlant !== firstPlant) {
        block(iwsRow + 2, `Die erste Anlage ${controller.firstPlant} passt nicht zu C3 (PR-02).`);
      }
      const expected = buildDeviceName(
        { iws, buildingGroup, plant: firstPlant, gaDevice: controller.gaDevice },
        catalog.scheme,
      );
      if (!expected.ok) {
        block(4, "Device Name in C4 lässt sich aus C2, C3 und IWS nicht bilden (PR-02).");
      } else if (
        controller.deviceName === "" ||
        controller.deviceName === "#N/A" ||
        controller.deviceName === "#NV"
      ) {
        issue(
          sheet,
          4,
          "warning",
          `Device Name in C4 fehlt. Aus C2, C3 und IWS ergibt sich ${expected.value} (PR-02).`,
        );
      } else if (controller.deviceName !== expected.value) {
        block(
          4,
          `Device Name «${controller.deviceName}» in C4 widerspricht C2, C3 oder IWS. Erwartet wird ${expected.value} (PR-02).`,
        );
      }
    }
    const names: Names = {
      iws: cabinet?.iws ?? iws,
      buildingGroup: cabinet?.buildingGroup ?? controller.buildingGroup,
      gaDevice: controller.gaDevice,
    };
    for (const device of controller.devices) {
      const headers = [device, ...(device.additionalHeaders ?? [])];
      const invalid = headers.filter((header) => isInvalidRoomCode(header.systemPart));
      if (invalid.length > 0) {
        for (const header of invalid) {
          const message = `Ungültiges Kürzel «${header.systemPart}». Raum oder Zone von R01–R99 bzw. Z01–Z99 angeben (PR-02).`;
          block(header.row, message);
        }
        continue;
      }
      for (const object of device.objects) {
        const original = object.stateTextReference;
        const target = reference(object.stateText, original);
        if (object.stateText !== undefined && target === undefined) {
          issue(
            controller.sheet,
            object.row,
            "warning",
            `${object.objectName}: Zustandstext fehlt in B2 des Projektkatalogs. Kein gültiger Verweis in AO (PR-14)`,
          );
        } else if (original !== undefined && original !== target) {
          issue(
            controller.sheet,
            object.row,
            "warning",
            `${object.objectName}: B2-Verweis ${original} passt im Projektkatalog nicht zum Zustandstext. Export in AO: ${target ?? "kein Verweis"} (PR-14)`,
          );
        }
      }
      const combination = findB4Combination(
        catalog.combinations,
        device.plant,
        device.systemPart,
        device.apparatus,
      );
      const b4Known = combination.ok;
      if (
        (catalog.scheme?.segments.includes("plant") ?? true) &&
        plantOfName(device.name, catalog.scheme) === undefined
      ) {
        b4.missingPlant++;
      }
      // PR-06 prüft jede Quellzeile, auch wenn der Import die Objekte unter einem Namen bündelt.
      const unknownBefore = b4.unknownRows;
      for (const header of headers) {
        const known =
          header === device
            ? b4Known
            : findB4Combination(
                catalog.combinations,
                device.plant,
                header.systemPart,
                header.apparatus,
              ).ok;
        if (!known) {
          b4.unknownRows++;
          issue(
            controller.sheet,
            header.row,
            "warning",
            device.name +
              ": " +
              header.systemPart +
              " + " +
              header.apparatus +
              " ist in B4 für Anlage " +
              device.plant +
              " nicht bekannt (PR-06)",
          );
        }
      }
      if (b4.unknownRows > unknownBefore) {
        b4.unknownDevices++;
      }
      if (combination.ok && combination.value.status === "retiring") {
        issue(
          controller.sheet,
          device.row,
          "warning",
          `${device.name}: ${device.systemPart} + ${device.apparatus} ist in B4 auslaufend (PR-07)`,
        );
      }
      const fit = fitTemplate(device, catalog.templates);
      let template: CatalogTemplate;
      let choice: B5TemplateChoice;
      let enabledOptionals: ReadonlyArray<string>;
      if (fit !== undefined && fit.removed.length === 0 && fit.added.length === 0) {
        template = fit.template;
        choice = { kind: "catalog", pattern: fit.template.pattern };
        enabledOptionals = fit.enabledOptionals;
      } else {
        // Variante einer Katalogvorlage oder neuer Apparat ohne Vorlage (FA-409, FA-411).
        const pattern = fit?.template.pattern ?? `Aaa${device.apparatus}NN`;
        const objects =
          fit === undefined ? device.objects.map(templateObjectOf) : variantObjects(fit);
        const key = variantKey(pattern, objects);
        const existing = variants.get(key);
        if (existing === undefined) {
          const reuse = catalog.projectTemplates.find(
            (entry) =>
              entry.pattern === pattern && variantKey(entry.pattern, entry.objects) === key,
          );
          variants.set(key, {
            key,
            pattern,
            base: fit?.template,
            title: fit?.template.title ?? `${device.apparatusText || device.apparatus}`,
            systemPart: fit?.template.systemPart ?? "Aaa",
            apparatus: device.apparatus,
            position: "NN",
            category: fit?.template.category ?? device.apparatusText,
            objects,
            devices: [device.name],
            existingId: reuse?.id,
            b4Request:
              fit === undefined
                ? {
                    plantCode: device.plant,
                    systemPart: canonicalSystemPart(device.systemPart),
                    apparatus: device.apparatus,
                  }
                : undefined,
          });
        } else {
          existing.devices.push(device.name);
        }
        template = {
          pattern,
          title: fit?.template.title ?? device.apparatus,
          version: 1,
          objects,
          category: "",
          systemPart: fit?.template.systemPart ?? "Aaa",
          apparatus: device.apparatus,
          position: "NN",
        };
        choice = { kind: "variant", key };
        enabledOptionals = objects
          .filter(
            (object) =>
              object.optional &&
              device.objects.some((entry) => addressOf(entry) === addressOf(object)),
          )
          .map(addressOf);
        if (fit === undefined) {
          issue(
            controller.sheet,
            device.row,
            "warning",
            `${device.name}: keine Vorlage für ${device.apparatus}; neue Projektvorlage mit B4-Antrag (FA-411)`,
          );
        }
      }
      const text = deviceDescriptionText(device);
      const planned = planObjectValues(
        template,
        device,
        names,
        enabledOptionals,
        text,
        catalog.scheme,
      );
      if (planned === undefined) {
        issue(
          controller.sheet,
          device.row,
          "error",
          `${device.name}: Objektnamen lassen sich nicht bilden (PR-02)`,
        );
        continue;
      }
      const designation = matchDesignation(text, {
        systemPartText: ownText(
          device.systemPartText,
          catalog.systemParts,
          canonicalSystemPart(device.systemPart),
        ),
        apparatusText: ownText(device.apparatusText, catalog.apparatus, device.apparatus),
        catalogSystemPart:
          catalog.systemParts.find((entry) => entry.code === canonicalSystemPart(device.systemPart))
            ?.name ?? device.systemPart,
        catalogApparatus:
          catalog.apparatus.find((entry) => entry.code === device.apparatus)?.name ??
          (device.apparatusText || device.apparatus),
      });
      if (designation.mismatch !== undefined) {
        issue(
          controller.sheet,
          device.row,
          "warning",
          `${device.name}: Description beginnt mit «${text}», Anlageteil und Apparat ergeben «${designation.mismatch}»; nach dem nächsten Speichern gilt «${designation.mismatch}»`,
        );
      }
      devices.push({
        device,
        sheet: controller.sheet,
        gaDevice: controller.gaDevice,
        template: choice,
        enabledOptionals,
        systemPartApparatusText: text,
        objectValues: planned.values,
        objectNames: planned.objectNames,
        targetDeviceName: planned.targetDeviceName,
        b4Known,
        systemPartText: designation.systemPartText,
        apparatusText: designation.apparatusText,
      });
    }
  }
  // PR-01 · KBOB 5.3.3 gilt über alle Controller und MS/TP-Blätter hinweg.
  const targets = new Set<string>();
  const collisions = new Set<string>();
  for (const device of devices) {
    for (const { target } of device.objectNames) {
      if (targets.has(target)) {
        collisions.add(target);
      }
      targets.add(target);
    }
  }
  const plannedDevices = devices.map((device) => {
    let nameCollision = false;
    for (const { source, target, row } of device.objectNames) {
      if (collisions.has(target)) {
        nameCollision = true;
        issue(
          device.sheet,
          row,
          "error",
          `Objekt ${source} ergibt den mehrfach belegten Zielnamen ${target} (PR-01).`,
        );
      } else if (source !== target) {
        issue(
          device.sheet,
          row,
          "warning",
          `Objektname in der Datei: ${source}. Aus dem Feldgerät ergibt sich ${target}. Zuordnung prüfen.`,
        );
      }
    }
    return { ...device, nameCollision };
  });
  return { b4, devices: plannedDevices, variants: [...variants.values()], issues, blockers };
}

// ── Abgleich vorhandener Feldgeräte (Pflichtenheft 6.2, ADR 0007, zweiter Schritt) ─────────────

/**
 * Objektfelder, bei denen man zwischen Datei und InfraLink wählt. Die Description entsteht aus Anlageteil,
 * Apparat und Texten; sie ist nicht wählbar, sondern folgt aus den gewählten Texten.
 */
export const B5_MERGE_FIELDS = [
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
export type B5MergeField = (typeof B5_MERGE_FIELDS)[number];

export function isB5MergeField(field: string): field is B5MergeField {
  return B5_MERGE_FIELDS.some((entry) => entry === field);
}

/** Wert eines Felds aus der Datei als Objektwert; Text-Individuell wie das Gerät heisst `null` (FA-505). */
export function b5FileValue(
  object: B5Object,
  field: B5MergeField,
  deviceTextIndividual: string,
): ObjectValues {
  switch (field) {
    case "textFix":
      return { textFix: object.textFix };
    case "textIndividual":
      return {
        textIndividual:
          object.textIndividual === deviceTextIndividual ? null : object.textIndividual,
      };
    case "stateText":
      return { stateText: object.stateText ?? null, stateSource: stateSource(object) ?? {} };
    case "notificationClass":
      return { notificationClass: object.notificationClass ?? null };
    case "alarmDefinition":
      return { alarmDefinition: object.alarmDefinition ?? null };
    case "gmsVisible":
      return { gmsVisible: object.gmsVisible };
    case "refObject":
      return { refObject: object.refObject ?? null };
    case "hwPoints":
      return { hwPoints: object.hwPoints };
    case "unit":
      return { unit: object.unit ?? null };
    case "remark":
      return { remark: object.remark ?? null };
    case "bmk":
      return { bmk: object.bmk ?? null };
    case "size":
      return { size: object.size ?? null };
    case "responsibility":
      return { responsibility: object.responsibility };
    default: {
      const unknown: never = field;
      return unknown;
    }
  }
}

/** Objekt, das nur die Datei hat, als eigenes Objekt des Geräts (FA-507). */
export function b5CustomObject(object: B5Object, deviceTextIndividual: string): CustomObjectValues {
  const values: ObjectValues = {};
  for (const field of B5_MERGE_FIELDS) {
    Object.assign(values, b5FileValue(object, field, deviceTextIndividual));
  }
  return { ...values, designation: object.designation, type: object.type, address: object.address };
}

/** ADR 0007: Nur das abschliessende |Feld gehört zum Abgleichsschlüssel. */
export function b5DifferenceRecord(key: string): string {
  const delimiter = key.lastIndexOf("|");
  return delimiter < 0 ? key : key.slice(0, delimiter);
}
