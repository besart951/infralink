import { findB4Combination, isRoomOrZone } from "../b4.ts";
import type { Deviation } from "../deviation.ts";
import { composeDescription } from "../description.ts";
import {
  isBpatPlaceholder,
  normalizeIpv4,
  normalizeNetworkField,
  networkFieldMessage,
  normalizeNetwork,
} from "../formats.ts";
import type {
  B4Combination,
  BacnetObject,
  ControllerHeader,
  FieldDevice,
  IwsCode,
} from "../model.ts";
import type { NamingScheme } from "../naming.ts";
import {
  buildFieldDeviceName,
  buildObjectName,
  FZAG_NAMING_SCHEME,
  parseObjectName,
} from "../naming.ts";
import { isValidDeviceInstance } from "../numbering.ts";
import { PLACEHOLDER_FIELDS } from "../model.ts";
import { countPlaceholders, objectAddress } from "../template.ts";
import { HW_POINTS, totalHwPoints } from "../values.ts";
import type { Finding, FindingTarget, RuleId, Severity } from "./finding.ts";

/** PR-14. Bei einem NC-Objekt ist die Adresse die Klasse. Eine optionale Angabe darf ihr nicht widersprechen. */
export function hasNcAddressConflict(
  object: Pick<BacnetObject, "type" | "address">,
  value: number | null | undefined,
): boolean {
  return object.type === "NC" && value !== null && value !== undefined && object.address !== value;
}

/** Alles, was die Prüfregeln für einen SPS-Controller brauchen. */
export type ControllerCheckInput = {
  readonly scheme?: NamingScheme;
  readonly name: {
    readonly iws: IwsCode;
    readonly buildingGroup: number;
    /** Erste Anlage des Schaltschranks, für den Device Name. */
    readonly firstPlant: number;
    readonly gaDevice: string;
  };
  /** Schaltschrank-Nr.; ohne Schaltschrank ist der Controller ungültig (PR-21). */
  readonly cabinetNumber: string | undefined;
  readonly header: ControllerHeader;
  readonly fieldDevices: ReadonlyArray<FieldDevice>;
  readonly catalog: {
    readonly b4: ReadonlyArray<B4Combination>;
    /** Zustandstexte aus B2. */
    readonly stateTexts: ReadonlySet<string>;
    /** Meldeklassen aus B3. */
    readonly notificationClasses: ReadonlySet<number>;
    /** Neueste veröffentlichte Version pro Vorlagenmuster. */
    readonly templateVersions: ReadonlyMap<string, number>;
  };
  /** Abweichungen pro Feldgerätename, berechnet mit `findDeviations` (PR-18). */
  readonly deviations: ReadonlyMap<string, ReadonlyArray<Deviation>>;
  /** Werte anderer Controller desselben Mandanten (PR-09, PR-11). */
  readonly tenant: {
    readonly deviceInstances: ReadonlySet<number>;
    readonly ipAddresses: ReadonlySet<string>;
  };
};

type HeaderInput = Pick<ControllerCheckInput, "cabinetNumber" | "header" | "tenant">;
type DeviceInput = Omit<ControllerCheckInput, keyof HeaderInput>;

type Context = {
  readonly input: DeviceInput;
  readonly scheme: NamingScheme;
  readonly controller: string;
  readonly findings: Array<Finding>;
};

function add(
  context: Pick<Context, "findings" | "controller">,
  rule: RuleId,
  severity: Severity,
  message: string,
  hint: string,
  target: Omit<FindingTarget, "controller"> = {},
): void {
  context.findings.push({
    rule,
    severity,
    message,
    hint,
    target: { controller: context.controller, ...target },
  });
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/** Zustandstext «-; -; …» aus der Excel-Liste bedeutet: kein Zustandstext. */
function hasStateText(stateText: string | undefined): stateText is string {
  return stateText !== undefined && /[^\s;-]/.test(stateText);
}

/** PR-09–11, PR-17 und PR-21 gelten einmal pro SPS, auch ohne IWS, Katalog oder Geräte. */
export function checkControllerHeader(
  controller: string,
  input: HeaderInput,
): ReadonlyArray<Finding> {
  const findings: Array<Finding> = [];
  const context = { controller, findings };
  if (input.cabinetNumber === undefined || input.cabinetNumber.trim() === "") {
    add(
      context,
      "PR-21",
      "blocks-save",
      "Der SPS-Controller gehört zu keinem Schaltschrank.",
      "Controller einem Schaltschrank zuordnen.",
    );
  }
  const header = input.header;
  const missingHeader = (
    [
      ["description", "Device Description", header.description],
      ["location", "Device Location", header.location],
      ["ipAddress", "IP-Adresse", header.ipAddress],
      ["subnetMask", "Subnetz", header.subnetMask],
      ["gateway", "Gateway", header.gateway],
    ] as const
  ).filter(([, , value]) => value.trim() === "" || isBpatPlaceholder(value));
  for (const [field, label] of missingHeader) {
    add(
      context,
      "PR-17",
      "blocks-submit-phase-5",
      `${label} des Controllers fehlt.`,
      `${label} eintragen.`,
      {
        field,
      },
    );
  }
  if (!isValidDeviceInstance(header.deviceInstance)) {
    add(
      context,
      "PR-09",
      "blocks-save",
      `Device Instance ${header.deviceInstance} liegt ausserhalb des BACnet-Bereichs 0–4'194'302.`,
      "Eine Device Instance im gültigen Bereich wählen.",
      { field: "deviceInstance" },
    );
  }
  if (input.tenant.deviceInstances.has(input.header.deviceInstance)) {
    add(
      context,
      "PR-09",
      "blocks-save",
      `Device Instance ${input.header.deviceInstance} ist im Mandanten bereits vergeben.`,
      "Den Vorschlag übernehmen oder eine freie Device Instance wählen.",
      { field: "deviceInstance" },
    );
  }
  checkNetwork(context, header);
  // Die Eindeutigkeit hängt weder vom Gateway noch von der Subnetzmaske ab.
  const ip = normalizeIpv4(header.ipAddress);
  if (ip.ok && input.tenant.ipAddresses.has(ip.value)) {
    add(
      context,
      "PR-11",
      "warning",
      `IP-Adresse ${ip.value} ist im Mandanten bereits vergeben.`,
      "Prüfen, ob die Adresse doppelt verwendet wird.",
      { field: "ipAddress" },
    );
  }
  return findings;
}

function checkNetwork(
  context: Pick<Context, "findings" | "controller">,
  header: ControllerHeader,
): void {
  const networkFields = ["ipAddress", "subnetMask", "gateway"] as const;
  if (networkFields.some((field) => header[field].trim() === "")) {
    // Unvollständig (PR-17 meldet das); ausgefüllte Adressen trotzdem einzeln prüfen (PR-10).
    for (const field of networkFields) {
      if (header[field].trim() !== "" && !normalizeNetworkField(field, header[field]).ok) {
        add(
          context,
          "PR-10",
          "blocks-save",
          `Ungültige Netzwerkangabe: ${header[field]}.`,
          networkFieldMessage(field),
          { field },
        );
      }
    }
    return;
  }
  const network = normalizeNetwork(header);
  if (!network.ok) {
    add(
      context,
      "PR-10",
      "blocks-save",
      `Ungültige Netzwerkangabe: ${network.error.value}.`,
      networkFieldMessage(network.error.field),
      { field: network.error.field },
    );
    return;
  }
  if (network.value.gatewayOutsideSubnet) {
    add(
      context,
      "PR-10",
      "warning",
      "Das Gateway liegt ausserhalb des Subnetzes.",
      "Gateway und Subnetzmaske prüfen.",
      {
        field: "gateway",
      },
    );
  }
}

function checkObject(
  context: Context,
  device: FieldDevice,
  fieldDevice: string,
  object: BacnetObject,
): void {
  const { input, scheme } = context;
  const objectName = object.objectName;
  const target = { fieldDevice, objectName };
  const parsed = parseObjectName(objectName, scheme);
  const expected = buildObjectName(
    {
      ...input.name,
      plant: device.plant,
      systemPart: device.systemPart,
      apparatus: device.apparatus,
      position: device.position,
      objectType: object.type,
      address: object.address,
    },
    scheme,
  );
  if (!parsed.ok || !expected.ok || expected.value !== objectName) {
    add(
      context,
      "PR-02",
      "blocks-save",
      `Object Name ${objectName === "" ? "(leer)" : objectName} entspricht nicht dem Namensschema.`,
      expected.ok ? `Erwartet: ${expected.value}.` : "Fehlende Teile wie den Anlagecode ergänzen.",
      target,
    );
  }
  const description = composeDescription({ systemPartApparatusText: object.description });
  if (!description.ok) {
    add(
      context,
      "PR-03",
      "blocks-save",
      description.error.reason === "too-long"
        ? `Die Description hat ${description.error.length} Zeichen, erlaubt sind 250.`
        : "Die Description enthält einen Zeilenumbruch.",
      "Text-Individuell oder Text-Fix kürzen.",
      { ...target, field: "description" },
    );
  }
  if (hasStateText(object.stateText) && !input.catalog.stateTexts.has(object.stateText)) {
    add(
      context,
      "PR-14",
      "blocks-save",
      `Zustandstext «${object.stateText}» fehlt in B2.`,
      "Einen Zustandstext aus B2 wählen.",
      { ...target, field: "stateText" },
    );
  }
  if (
    object.notificationClass !== undefined &&
    !input.catalog.notificationClasses.has(object.notificationClass)
  ) {
    add(
      context,
      "PR-14",
      "blocks-save",
      `Meldeklasse ${object.notificationClass} fehlt in B3.`,
      "Eine Meldeklasse aus B3 wählen.",
      { ...target, field: "notificationClass" },
    );
  }
  if (object.type === "NC") {
    // Bei NC-Objekten ist die Adresse die Meldeklasse (NC007 = Meldeklasse 7), wie in der Excel-Liste.
    if (!input.catalog.notificationClasses.has(object.address)) {
      add(
        context,
        "PR-14",
        "blocks-save",
        `NC-Objekt ${objectAddress(object.type, object.address)}: Meldeklasse ${object.address} fehlt in B3.`,
        "Als Adresse eine Meldeklasse aus B3 wählen.",
        { ...target, field: "address" },
      );
    } else if (hasNcAddressConflict(object, object.notificationClass)) {
      add(
        context,
        "PR-14",
        "blocks-save",
        `NC-Objekt ${objectAddress(object.type, object.address)} verweist auf Meldeklasse ${object.notificationClass}.`,
        "Adresse und Meldeklasse eines NC-Objekts müssen gleich sein.",
        { ...target, field: "notificationClass" },
      );
    }
  }
  const invalidCounts = HW_POINTS.filter((point) => {
    const count = object.hwPoints[point];
    return count !== undefined && (!Number.isInteger(count) || count < 0);
  });
  if (invalidCounts.length > 0) {
    add(
      context,
      "PR-20",
      "blocks-save",
      `Ungültige Anzahl HW-Punkte bei ${invalidCounts.join(", ")}.`,
      "Pro HW-Typ eine ganze Anzahl ab 0 eintragen.",
      { ...target, field: "hwPoints" },
    );
  }
  for (const field of PLACEHOLDER_FIELDS) {
    const text = object[field];
    if (text !== undefined && countPlaceholders(text) > 0) {
      add(
        context,
        "PR-15",
        "blocks-submit-phase-5",
        `Offener Platzhalter: ${text}.`,
        "Die Werte für ??? eintragen.",
        { ...target, field },
      );
    }
  }
}

function checkFieldDevice(
  context: Context,
  device: FieldDevice,
  seenObjectNames: Map<string, string>,
  seenDeviceNames: Set<string>,
): void {
  const { input } = context;
  const { fieldDevice, valid } = buildDeviceTarget(context, device);
  if (valid && seenDeviceNames.has(fieldDevice)) {
    // Ein Befund für das doppelte Gerät statt einer pro Objekt.
    add(
      context,
      "PR-01",
      "blocks-save",
      `Feldgerät ${fieldDevice} ist im Controller doppelt.`,
      "Position des Feldgeräts ändern.",
      { fieldDevice },
    );
    return;
  }
  seenDeviceNames.add(fieldDevice);
  if (!valid) {
    add(
      context,
      "PR-02",
      "blocks-save",
      `Feldgerät ${fieldDevice} entspricht nicht dem Namensschema.`,
      "Anlage, Anlageteil, Apparat und Position prüfen.",
      {
        fieldDevice,
      },
    );
  }

  const combination = findB4Combination(
    input.catalog.b4,
    device.plant,
    device.systemPart,
    device.apparatus,
  );
  if (!combination.ok) {
    add(
      context,
      "PR-06",
      "blocks-submit",
      `${device.systemPart} + ${device.apparatus} ist in B4 für Anlage ${device.plant} nicht definiert.`,
      "Eine zulässige Kombination wählen oder einen B4-Antrag stellen.",
      { fieldDevice },
    );
  } else if (combination.value.status === "retiring") {
    add(
      context,
      "PR-07",
      "warning",
      `${device.systemPart} + ${device.apparatus} ist in B4 auslaufend.`,
      "Das Feldgerät auf eine aktive Kombination umstellen.",
      { fieldDevice },
    );
  }

  const latest = input.catalog.templateVersions.get(device.template.pattern);
  if (latest !== undefined && latest > device.template.version) {
    add(
      context,
      "PR-19",
      "hint",
      `Vorlage ${device.template.pattern} ist veraltet (Version ${device.template.version}, aktuell ${latest}).`,
      "Update-Vorschlag ansehen und bewusst übernehmen.",
      { fieldDevice },
    );
  }

  if (
    isRoomOrZone(device.systemPart) &&
    (device.roomNumber === undefined || device.roomNumber.trim() === "")
  ) {
    add(
      context,
      "PR-16",
      "blocks-submit-phase-3",
      "Für Anlageteil Raum/Zone fehlt die Raum-Nr.",
      "Raum-Nr. am Feldgerät eintragen.",
      {
        fieldDevice,
        field: "roomNumber",
      },
    );
  }
  if (device.template.pattern.trim() === "") {
    add(
      context,
      "PR-16",
      "blocks-submit-phase-3",
      "Dem Feldgerät fehlt die Vorlage.",
      "Eine Vorlage wählen.",
      {
        fieldDevice,
        field: "template",
      },
    );
  }

  const hwObjects = device.objects.filter((object) => totalHwPoints(object.hwPoints) > 0);
  if (hwObjects.length > 0) {
    // BMK am Gerät oder an jedem HW-Objekt (FA-510).
    const bmk =
      isBlank(device.bmk) && hwObjects.some((object) => isBlank(object.bmk))
        ? undefined
        : "vorhanden";
    const missing = (
      [
        ["supplier", "Lieferant", device.specification.supplier],
        ["make", "Fabrikat", device.specification.make],
        ["model", "Typ", device.specification.model],
        ["bmk", "BMK", bmk],
      ] as const
    ).filter(([, , value]) => isBlank(value));
    for (const [field, label] of missing) {
      add(
        context,
        "PR-17",
        "blocks-submit-phase-5",
        `${label} fehlt für ein Feldgerät mit HW-Punkten.`,
        `${label} eintragen.`,
        {
          fieldDevice,
          field,
        },
      );
    }
  }

  const addresses = new Map<string, string | undefined>();
  for (const object of device.objects) {
    const address = objectAddress(object.type, object.address);
    if (addresses.has(address)) {
      add(
        context,
        "PR-12",
        "blocks-save",
        `Adresse ${address} kommt im Feldgerät doppelt vor.`,
        "Eine freie Adresse wählen.",
        {
          fieldDevice,
          objectName: object.objectName,
        },
      );
    }
    // PR-18: Nur bei eindeutiger Adresse ist ein Sprung zum Objekt möglich.
    addresses.set(address, addresses.has(address) ? undefined : object.objectName);
  }
  for (const deviation of input.deviations.get(fieldDevice) ?? []) {
    add(
      context,
      "PR-18",
      "warning",
      deviation.kind === "custom-object"
        ? `Eigenes Objekt ${deviation.address} ausserhalb der Vorlage.`
        : `${deviation.address}: ${deviation.field} weicht von der Vorlage ab.`,
      "Beim Prüfen einzeln bestätigen.",
      {
        fieldDevice,
        objectName: addresses.get(deviation.address),
        field: deviation.kind === "overridden" ? deviation.field : undefined,
      },
    );
  }

  for (const object of device.objects) {
    if (
      object.refObject !== undefined &&
      object.refObject.trim() !== "" &&
      object.refObject !== "-"
    ) {
      // Alternativen «AO01/BO01»: mindestens eine muss vorhanden sein (PR-13).
      const references = object.refObject.split("/").map((part) => part.trim());
      if (!references.some((reference) => addresses.has(reference))) {
        add(
          context,
          "PR-13",
          "blocks-save",
          `Ref.Obj. ${object.refObject} existiert im Feldgerät nicht.`,
          "Auf ein vorhandenes Objekt desselben Feldgeräts verweisen.",
          { fieldDevice, objectName: object.objectName, field: "refObject" },
        );
      }
    }
    const first = seenObjectNames.get(object.objectName);
    if (first !== undefined) {
      add(
        context,
        "PR-01",
        "blocks-save",
        `Object Name ${object.objectName} ist im Controller doppelt (bereits in ${first}).`,
        "Position des Feldgeräts ändern.",
        { fieldDevice, objectName: object.objectName },
      );
    } else {
      seenObjectNames.set(object.objectName, fieldDevice);
    }
    checkObject(context, device, fieldDevice, object);
  }
}

function buildDeviceTarget(context: Context, device: FieldDevice) {
  const name = buildFieldDeviceName({ ...context.input.name, ...device }, context.scheme);
  return {
    valid: name.ok,
    fieldDevice: name.ok
      ? name.value
      : `${device.systemPart}${device.apparatus}${String(device.position).padStart(2, "0")}`,
  };
}

function checkInstanceNumbers(context: Context): void {
  const seen = new Set<string>();
  for (const device of context.input.fieldDevices) {
    for (const object of device.objects) {
      if (object.instanceNumber === undefined) {
        continue;
      }
      const key = `${object.type}:${object.instanceNumber}`;
      if (seen.has(key)) {
        add(
          context,
          "PR-12",
          "blocks-save",
          `Instanznummer ${object.instanceNumber} für ${object.type} ist im Controller doppelt.`,
          "Den Vorschlag übernehmen oder eine freie Instanznummer wählen.",
          {
            fieldDevice: buildDeviceTarget(context, device).fieldDevice,
            objectName: object.objectName,
            field: "instanceNumber",
          },
        );
      }
      seen.add(key);
    }
  }
}

/**
 * Prüft einen SPS-Controller mit allen Feldgeräten und Objekten gegen die Prüfregeln (Kapitel 5).
 * Liefert alle Befunde; welche eine Aktion blockieren, entscheidet `blockingFindings`.
 */
export function checkControllerRules(input: ControllerCheckInput): ReadonlyArray<Finding> {
  return [...checkControllerHeader(input.name.gaDevice, input), ...checkControllerDevices(input)];
}

/** Geräte und Objekte eines einzelnen GA-Blatts prüfen (FA-209). */
export function checkControllerDevices(input: DeviceInput): ReadonlyArray<Finding> {
  const scheme = input.scheme ?? FZAG_NAMING_SCHEME;
  const context: Context = { input, scheme, controller: input.name.gaDevice, findings: [] };
  const seenObjectNames = new Map<string, string>();
  const seenDeviceNames = new Set<string>();
  for (const device of input.fieldDevices) {
    checkFieldDevice(context, device, seenObjectNames, seenDeviceNames);
  }
  checkInstanceNumbers(context);
  return context.findings;
}
