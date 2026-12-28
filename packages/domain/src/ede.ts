import type { B5Object } from "./b5.ts";
import { csvCell, safeCsvText } from "./csv.ts";
import { isCurrentInstance } from "./instance-match.ts";
import type { InstanceBook, InstanceProof } from "./instance-match.ts";
import { isValidDeviceInstance, MAX_DEVICE_INSTANCE, suggestInstanceNumber } from "./numbering.ts";
import { err, ok } from "./result.ts";
import type { Result } from "./result.ts";
import type { BacnetObjectType } from "./values.ts";

export type EdeObject = Pick<
  B5Object,
  | "objectName"
  | "type"
  | "instanceNumber"
  | "description"
  | "unit"
  | "alarmDefinition"
  | "notificationClass"
  | "stateText"
  | "stateTextReference"
>;
type Input = {
  readonly gaDevice: string;
  readonly deviceInstance: number | undefined;
  readonly day: string;
  readonly objects: ReadonlyArray<EdeObject>;
};
export type EdeTarget = {
  readonly objectName: string;
  readonly type: BacnetObjectType;
  readonly instanceNumber: number;
  readonly unitCode: number | null;
  readonly stateTexts: ReadonlyArray<string>;
};
type Preview = {
  readonly targets: ReadonlyArray<EdeTarget>;
  readonly proposed: number;
  readonly files: Readonly<Record<string, string>>;
};
export type EdeError = { readonly code: "EDE_INPUT"; readonly message: string };
type Cell = string | number | null;
type Code = readonly [number, string];

// BACnetObjectType und BACnetEngineeringUnits gemäss BIG-EU EDE 2.3.
const TYPES: Readonly<Record<BacnetObjectType, Code>> = {
  AI: [0, "Analog Input"],
  AO: [1, "Analog Output"],
  AV: [2, "Analog Value"],
  BI: [3, "Binary Input"],
  BO: [4, "Binary Output"],
  BV: [5, "Binary Value"],
  CA: [6, "Calendar"],
  EE: [9, "Event-Enrollment"],
  LP: [12, "Loop"],
  MI: [13, "Multistate Input"],
  MO: [14, "Multistate Output"],
  NC: [15, "Notification Class"],
  SC: [17, "Schedule"],
  MV: [19, "Multistate Value"],
  TL: [20, "Trend Log"],
};
const UNITS = new Map<string, Code>([
  ["m²", [0, "square-meters"]],
  ["mA", [2, "milliamperes"]],
  ["A", [3, "amperes"]],
  ["Ω", [4, "ohms"]],
  ["V", [5, "volts"]],
  ["kV", [6, "kilovolts"]],
  ["MV", [7, "megavolts"]],
  ["VA", [8, "volt-amperes"]],
  ["kVA", [9, "kilovolt-amperes"]],
  ["MVA", [10, "megavolt-amperes"]],
  ["var", [11, "volt-amperes-reactive"]],
  ["kvar", [12, "kilovolt-amperes-reactive"]],
  ["J", [16, "joules"]],
  ["kJ", [17, "kilojoules"]],
  ["Wh", [18, "watt-hours"]],
  ["kWh", [19, "kilowatt-hours"]],
  ["Hz", [27, "hertz"]],
  ["%rF", [29, "percent-relative-humidity"]],
  ["mm", [30, "millimeters"]],
  ["m", [31, "meters"]],
  ["W/m²", [35, "watts-per-square-meter"]],
  ["lx", [37, "luxes"]],
  ["kg", [39, "kilograms"]],
  ["kg/s", [42, "kilograms-per-second"]],
  ["kg/min", [43, "kilograms-per-minute"]],
  ["kg/h", [44, "kilograms-per-hour"]],
  ["W", [47, "watts"]],
  ["kW", [48, "kilowatts"]],
  ["MW", [49, "megawatts"]],
  ["Pa", [53, "pascals"]],
  ["kPa", [54, "kilopascals"]],
  ["bar", [55, "bars"]],
  ["°C", [62, "degrees-celsius"]],
  ["K", [63, "degrees-kelvin"]],
  ["°F", [64, "degrees-fahrenheit"]],
  ["d", [70, "days"]],
  ["h", [71, "hours"]],
  ["min", [72, "minutes"]],
  ["s", [73, "seconds"]],
  ["m/s", [74, "meters-per-second"]],
  ["km/h", [75, "kilometers-per-hour"]],
  ["m³", [80, "cubic-meters"]],
  ["l", [82, "liters"]],
  ["m³/s", [85, "cubic-meters-per-second"]],
  ["l/s", [87, "liters-per-second"]],
  ["l/min", [88, "liters-per-minute"]],
  ["°", [90, "degrees-angular"]],
  ["ppm", [96, "parts-per-million"]],
  ["ppb", [97, "parts-per-billion"]],
  ["%", [98, "percent"]],
  ["%/s", [99, "percent-per-second"]],
  ["1/min", [100, "per-minute"]],
  ["rpm", [104, "revolutions-per-minute"]],
  ["kΩ", [122, "kilohms"]],
  ["MΩ", [123, "megohms"]],
  ["mV", [124, "millivolts"]],
  ["MJ", [126, "megajoules"]],
  ["kHz", [129, "kilohertz"]],
  ["MHz", [130, "megahertz"]],
  ["mW", [132, "milliwatts"]],
  ["hPa", [133, "hectopascals"]],
  ["mbar", [134, "millibars"]],
  ["m³/h", [135, "cubic-meters-per-hour"]],
  ["l/h", [136, "liters-per-hour"]],
  ["kWh/m²", [137, "kilowatt-hours-per-square-meter"]],
  ["MWh", [146, "megawatt-hours"]],
  ["ms", [159, "milliseconds"]],
  ["m³/min", [165, "cubic-meters-per-minute"]],
  ["km", [193, "kilometers"]],
  ["g", [195, "grams"]],
  ["mg", [196, "milligrams"]],
  ["ml", [197, "milliliters"]],
  ["dB", [199, "decibels"]],
]);

function unitCode(symbol: string): Code | undefined {
  return UNITS.get(
    symbol
      .trim()
      .replace("m3", "m³")
      .replace("m2", "m²")
      .replace(/^L(?=\/|$)/, "l")
      .replace(/^lux$/, "lx")
      .replace(/^U\/min$/, "rpm")
      .replace(/^% rF$/, "%rF"),
  );
}

function invalid(message: string): Result<never, EdeError> {
  return err({ code: "EDE_INPUT", message });
}

/** FA-824. Ein neuer Formatentscheid darf alte Prüfstände nie umdeuten. */
export const EDE_PROPOSAL = {
  layout: "2.3",
  edition: 1,
  encoding: "utf8",
  delimiter: ";",
  status: "proposal",
} as const;

function csv(rows: ReadonlyArray<ReadonlyArray<Cell>>, width: number): string {
  return (
    rows
      .map(
        (row) =>
          row.map(csvCell).join(EDE_PROPOSAL.delimiter) +
          EDE_PROPOSAL.delimiter.repeat(width - row.length),
      )
      .join("\r\n") + "\r\n"
  );
}

function codes(entries: ReadonlyMap<number, string>): Array<[number, string]> {
  return Array.from(entries).sort(([a], [b]) => a - b);
}

const COLUMNS = [
  "# keyname",
  "device obj.-instance",
  "object-name",
  "object-type",
  "object-instance",
  "description",
  "present-value-default",
  "min-present-value",
  "max-present-value",
  "settable",
  "supports COV",
  "hi-limit",
  "low-limit",
  "state-text-reference",
  "unit-code",
  "vendor-specific-address",
  "notification-class",
];

function dataTable(input: Input, proposed: number, rows: ReadonlyArray<ReadonlyArray<Cell>>) {
  return csv(
    [
      ["# Engineering-Data-Exchange - B.I.G.-EU"],
      ["PROJECT_NAME", input.gaDevice + " – Prüfausgabe (" + proposed + " Instanzvorschläge)"],
      ["VERSION_OF_REFERENCEFILE", EDE_PROPOSAL.edition],
      ["TIMESTAMP_OF_LAST_CHANGE", input.day],
      ["AUTHOR_OF_LAST_CHANGE", "InfraLink"],
      ["VERSION_OF_LAYOUT", EDE_PROPOSAL.layout],
      COLUMNS.map((_, index) =>
        index === 0 ? "#mandatory" : index < 5 ? "mandatory" : "optional",
      ),
      COLUMNS,
      ...rows,
    ],
    COLUMNS.length,
  );
}

function orderedStates(text: string) {
  return text.split(";").map((part) => part.trim());
}

function stateTable(states: ReadonlyMap<number, string>) {
  const rows = codes(states).map(([ref, text]) => [ref, ...orderedStates(text)]);
  const width = rows.reduce((max, row) => Math.max(max, row.length), 3);
  const headings = ["#Reference Number", "Text 1 or Inactive-Text", "Text 2 or Active-Text"];
  while (headings.length < width) {
    headings.push("Text " + headings.length);
  }
  return csv([["#State Text Reference"], headings, ...rows], width);
}

// AN enthält auch Freitext, Vorgaben und offene ???. Nur ausdrücklich bezeichnete Grenzen lesen.
export function alarmFields(object: Pick<EdeObject, "type" | "unit" | "alarmDefinition">) {
  const text = object.alarmDefinition?.trim() ?? "";
  const limits = new Map<string, number>();
  const units = new Set<Code>();
  let unknown = false;
  if (object.type === "AI" || object.type === "AO" || object.type === "AV") {
    const register = (symbol: string) => {
      if (!symbol || /^(?:Individuell|\?{3})$/i.test(symbol)) {
        return;
      }
      const code = unitCode(symbol);
      if (code) {
        units.add(code);
      } else {
        unknown = true;
      }
    };
    // Das Komma vor einer neuen Angabe trennt Felder. Ein Dezimalkomma gehört zum Wert.
    for (const field of text.split(/[;\r\n]|,(?=\s*(?:(?:High|Low)_Limit|Einheit\b))/i)) {
      const part = field.trim();
      const label = /^Einheit(?:\s+|[:=])/i.exec(part);
      if (label) {
        register(
          part
            .slice(label[0].length)
            .trim()
            .replace(/^[:=]\s*/, ""),
        );
        continue;
      }
      const match = /\b(High|Low)_Limit\s*=\s*([-+]?\d+(?:[.,]\d+)?|\?{3})(.*)$/i.exec(part);
      if (!match?.[1] || !match[2]) {
        const direct = unitCode(part);
        if (direct) {
          units.add(direct);
        }
        continue;
      }
      const value = Number(match[2].replace(",", "."));
      if (Number.isFinite(value)) {
        limits.set(match[1].toLowerCase(), value);
      }
      register((match[3] ?? "").trim().replace(/^\/\s*/, ""));
    }
  }
  const explicit = object.unit?.trim() ? unitCode(object.unit) : undefined;
  if (explicit) {
    units.add(explicit);
  }
  return {
    high: limits.get("high") ?? null,
    low: limits.get("low") ?? null,
    unit: units.values().next().value,
    symbol: [...UNITS].find(([, code]) => units.has(code))?.[0],
    conflict: unknown || units.size > 1 || (!!object.unit?.trim() && !explicit),
  };
}

/** PR-12: Zuerst alle gespeicherten Nummern reservieren. Vorschläge sind nur innerhalb dieses Pakets gültig. */
function instances(objects: ReadonlyArray<EdeObject>): Result<Map<string, number>, EdeError> {
  const used = new Map<BacnetObjectType, Set<number>>();
  const names = new Set<string>();
  const suggestions = new Map<string, number>();
  for (const { objectName, type, instanceNumber } of objects) {
    if (!objectName.trim() || names.has(objectName)) {
      return invalid("Ein Object Name fehlt oder ist doppelt. Bitte PR-12 prüfen.");
    }
    names.add(objectName);
    const reserved = used.get(type) ?? new Set<number>();
    used.set(type, reserved);
    if (instanceNumber === undefined) {
      continue;
    }
    if (!isValidDeviceInstance(instanceNumber) || reserved.has(instanceNumber)) {
      return invalid("Instanznummer für " + type + " ungültig oder doppelt. Bitte PR-12 prüfen.");
    }
    reserved.add(instanceNumber);
  }
  // Pro Typ nur einmal nach dem höchsten Wert suchen, danach linear weiterzählen.
  for (const [type, reserved] of used) {
    const initial = suggestInstanceNumber(reserved);
    let next = initial.ok ? initial.value : MAX_DEVICE_INSTANCE + 1;
    for (const object of objects) {
      if (object.type !== type || object.instanceNumber !== undefined) {
        continue;
      }
      if (next > MAX_DEVICE_INSTANCE) {
        next = 1;
      }
      while (reserved.has(next)) {
        next++;
      }
      if (next > MAX_DEVICE_INSTANCE) {
        return invalid("Keine freie Instanznummer für " + type + ".");
      }
      suggestions.set(object.objectName, next);
      reserved.add(next);
      next++;
    }
  }
  return ok(suggestions);
}

/** BIG-EU 2.3 – Prüfausgabe aus dem validierten Arbeitsstand, nie aus historischen B5-Quellwerten. */
export function edePreview(input: Input): Result<Preview, EdeError> {
  const { gaDevice, deviceInstance } = input;
  if (
    !/^[A-Z]AA$/.test(gaDevice) ||
    deviceInstance === undefined ||
    !isValidDeviceInstance(deviceInstance)
  ) {
    return invalid("Bitte zuerst die Device Instance des Controllers prüfen (PR-09).");
  }
  if (input.objects.length === 0) {
    return invalid("Dieser Controller hat noch keine BACnet-Objekte.");
  }
  const objects = input.objects.toSorted((a, b) =>
    a.objectName < b.objectName ? -1 : a.objectName > b.objectName ? 1 : 0,
  );
  const numbers = instances(objects);
  if (!numbers.ok) {
    return numbers;
  }
  const states = new Map<number, string>();
  const units = new Map<number, string>();
  const types = new Map<number, string>();
  const rows: Array<Array<Cell>> = [];
  const targets: Array<EdeTarget> = [];
  for (const object of objects) {
    const { objectName, stateText, stateTextReference: ref } = object;
    const [type, name] = TYPES[object.type];
    types.set(type, name);
    if (stateText) {
      if (
        ref === undefined ||
        !Number.isSafeInteger(ref) ||
        ref < 1 ||
        (states.has(ref) && states.get(ref) !== stateText)
      ) {
        return invalid(
          "B2-Verweis fehlt oder ist widersprüchlich. Bitte die Zustandstexte prüfen (PR-14).",
        );
      }
      states.set(ref, stateText);
    }
    const { high, low, unit, conflict } = alarmFields(object);
    if (conflict) {
      return invalid("Unbekannte oder widersprüchliche BACnet-Einheit. Bitte AT und AN prüfen.");
    }
    if (unit) {
      units.set(...unit);
    }
    const instance = object.instanceNumber ?? numbers.value.get(objectName);
    if (instance === undefined) {
      return invalid("Keine Instanznummer verfügbar.");
    }
    targets.push({
      objectName,
      type: object.type,
      instanceNumber: instance,
      unitCode: unit?.[0] ?? null,
      stateTexts: stateText ? orderedStates(stateText).map(safeCsvText) : [],
    });
    rows.push([
      objectName,
      deviceInstance,
      objectName,
      type,
      instance,
      object.description,
      null,
      null,
      null,
      null,
      null,
      high,
      low,
      stateText ? (ref ?? null) : null,
      unit?.[0] ?? null,
      null,
      object.notificationClass ?? null,
    ]);
  }
  const proposed = numbers.value.size;
  return ok({
    targets,
    proposed,
    files: {
      [gaDevice + "_EDE.csv"]: dataTable(input, proposed, rows),
      [gaDevice + "_StateTexts.csv"]: stateTable(states),
      [gaDevice + "_Units.csv"]: csv(
        [["#Encoding of BACnet Engineering Units"], ["#Code", "Unit Text"], ...codes(units)],
        2,
      ),
      [gaDevice + "_ObjTypes.csv"]: csv(
        [["#Encoding of BACnet Object Types"], ["#Code", "Object Type"], ...codes(types)],
        4,
      ),
    },
  });
}

export type EdeAssignment = EdeTarget & {
  readonly objectId: string;
  readonly importVersion: number;
};

type DeliveryBook = Omit<InstanceBook, "proofs"> & {
  readonly proofs: ReadonlyMap<string, InstanceProof & { readonly version: number }>;
};

const missingEvidence = () =>
  invalid("Bitte alle programmierten Instanzen dieser SPS im Bestand abgleichen und bestätigen.");

/** T-33. Nur bei vollständigem, passendem Nachweis aller Positionen für die Übergabe vorbereiten. */
export function edeDelivery(input: Input, book: DeliveryBook) {
  if (
    input.gaDevice !== book.controller ||
    input.deviceInstance !== book.deviceInstance ||
    input.objects.length !== book.objects.length
  ) {
    return missingEvidence();
  }
  const result = edePreview(input);
  if (!result.ok) {
    return result;
  }
  if (result.value.proposed) {
    return missingEvidence();
  }
  const byName = new Map(book.objects.map((o) => [o.objectName, o]));
  const assignments: Array<EdeAssignment> = [];
  for (const entry of result.value.targets) {
    const object = byName.get(entry.objectName);
    if (!object || object.type !== entry.type || object.instanceNumber !== entry.instanceNumber) {
      return missingEvidence();
    }
    const proof = book.proofs.get(object.id);
    if (!proof || !isCurrentInstance(object, book.deviceInstance, proof)) {
      return missingEvidence();
    }
    byName.delete(entry.objectName);
    assignments.push({ ...entry, objectId: object.id, importVersion: proof.version });
  }
  return ok({ format: EDE_PROPOSAL, files: result.value.files, assignments });
}
