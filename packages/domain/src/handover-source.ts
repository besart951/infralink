import type { FieldDeviceSpecification } from "./model.ts";
import type { Responsibility, ControllerStatus, BacnetObjectType } from "./values.ts";
import type { FunctionBlock, FunctionDevice, FunctionItem } from "./functions.ts";
import type { IoModule } from "./hardware.ts";
import { handoverAlarm, handoverFunctions, handoverIo, handoverRow } from "./handover.ts";
import type { HandoverSheet } from "./handover.ts";
import { formatGaDevice } from "./naming.ts";
import { projectPlanSummary } from "./plan-occurrences.ts";
import type { Finding, Severity } from "./rules/finding.ts";
import { objectAddress } from "./template.ts";

/** FA-818 · Ausschliesslich gespeicherte Werte. Keine Übernahme der instanzbezogenen Vorschläge aus EDE. */
type Device = {
  name: string;
  row: {
    id: string;
    version: number;
    mstpDeviceId: string | null;
    plantCode: number;
    systemPart: string;
    apparatus: string;
    position: number;
    roomNumberConfirmed: boolean;
    roomNumber: string | null;
    bmk: string | null;
    textIndividual: string | null;
    responsibility: Responsibility;
    templatePattern: string;
    templateVersion: number;
    catalogVersionId: string;
    specification: FieldDeviceSpecification;
  };
};
type Point = {
  deviceName: string;
  row: {
    id: string;
    version: number;
    fieldDeviceId: string;
    type: BacnetObjectType;
    objectName: string;
    address: number;
    instanceNumber: number | null;
    description: string;
    stateText: string | null;
    refObject: string | null;
    unit: string | null;
    bmk: string | null;
    remark: string | null;
    size: string | null;
    notificationClass: number | null;
    alarmDefinition: string | null;
    gmsVisible: boolean;
    responsibility: Responsibility;
    hwDo: number;
    hwAo: number;
    hwDi: number;
    hwAi: number;
  };
};
type Controller = {
  id: string;
  letter: string;
  description: string;
  location: string;
  status: ControllerStatus;
  deviceInstance: number;
};
type Site = Parameters<typeof projectPlanSummary>[0][number];
type HandoverSource = {
  controller: Controller;
  bus: ReadonlyArray<{ id: string; name: string; letter: string; deviceTypeLetter: string }>;
  devices: ReadonlyArray<Device>;
  objects: ReadonlyArray<Point>;
  hardware: { version: number; modules: ReadonlyArray<IoModule> } | null;
  expired: ReadonlyArray<string>;
  alarms: ReadonlyArray<{ catalogId: string; number: number; name: string; category: string }>;
  functions: { version: number; items: ReadonlyArray<FunctionItem> } | null;
  blocks: ReadonlyArray<FunctionBlock>;
  comments: ReadonlyArray<{ id: string; text: string; target: string }>;
  cases: ReadonlyArray<{ id: string; label: string; plan: string; note: string }>;
  plans: ReadonlyArray<{
    id: string;
    seriesId: string;
    title: string;
    number: string;
    index: string;
    questions: ReadonlyArray<{ identity: string; page: number | null; message: string }>;
    positions: ReadonlyArray<Omit<Site["positions"][number], "device"> & { deviceId: string }>;
  }>;
  findings: ReadonlyArray<Finding>;
};
const statusText = {
  draft: "Entwurf",
  "review-phase-3": "Prüfung Phase 3",
  "released-phase-3": "Freigabe Phase 3",
  "execution-phase-5": "Ausführung Phase 5",
  "review-phase-5": "Prüfung Phase 5",
  accepted: "Abgenommen",
} satisfies Record<ControllerStatus, string>;
const impact = {
  "blocks-submit": "Sperrt Einreichen",
  "blocks-submit-phase-3": "Sperrt Einreichen Phase 3",
  "blocks-submit-phase-5": "Sperrt Einreichen Phase 5",
  "blocks-save": "Sperrt Speichern",
  warning: "Warnung",
  hint: "Hinweis",
} satisfies Record<Severity, string>;
const sortByName = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
function deviceSheets(source: HandoverSource) {
  const { controller: sps } = source;
  const units: HandoverSheet = {
    name: "Automation",
    columns: [
      "GA-Gerät",
      "Art",
      "Beschreibung",
      "Device Instance",
      "Standort",
      "SPS-Status",
      "Kanalplan",
      "Funktionsbeschrieb",
    ],
    rows: [],
  };
  const devices: HandoverSheet = {
    name: "Feldgeräte",
    columns: [
      "Feldgerät",
      "GA-Gerät",
      "Anlage",
      "Teil",
      "Apparat",
      "Position",
      "Raum-Nr.",
      "BMK",
      "Zusatztext",
      "Verantwortung",
      "Vorlage",
      "Version",
      "Lieferant",
      "Fabrikat",
      "Typ",
      "Art",
      "Grösse BA",
      "Montageort",
      "Phasen",
      "Stromart",
      "Strom",
      "Leistung",
      "Drehzahl",
    ],
    rows: [],
  };
  const ga = new Map<string | null, string>();
  for (const unit of [null, ...source.bus]) {
    const code = formatGaDevice(sps.letter, unit?.letter, unit?.deviceTypeLetter);
    const label = code.ok ? code.value : "Offen";
    ga.set(unit?.id ?? null, label);
    units.rows.push(
      handoverRow(unit?.id ?? sps.id, label, [
        label,
        unit ? "MS/TP" : "SPS",
        unit ? unit.name : sps.description,
        unit ? null : sps.deviceInstance,
        unit ? "–" : sps.location,
        statusText[sps.status],
        source.hardware?.version,
        source.functions?.version,
      ]),
    );
  }
  for (const { row: d, name } of source.devices) {
    const m = d.specification;
    devices.rows.push(
      handoverRow(d.id, name, [
        name,
        ga.get(d.mstpDeviceId),
        d.plantCode,
        d.systemPart,
        d.apparatus,
        d.position,
        d.roomNumberConfirmed ? d.roomNumber : null,
        d.bmk,
        d.textIndividual,
        d.responsibility,
        d.templatePattern,
        d.templateVersion,
        m.supplier,
        m.make,
        m.model,
        m.kind,
        m.size,
        m.mountingLocation,
        m.phases,
        m.currentType,
        m.current,
        m.power,
        m.speed,
      ]),
    );
  }
  return { units, devices };
}

function pointSheets(source: HandoverSource) {
  const objects: HandoverSheet = {
    name: "BACnet",
    columns: [
      "Object Name",
      "Feldgerät",
      "Objekttyp",
      "Objektadresse",
      "Instanznummer",
      "Description",
      "Zustandstext",
      "Referenzobjekt",
      "Einheit",
      "Messbereich",
      "Grösse BA",
      "BMK",
      "Bemerkung",
      "GMS sichtbar",
      "Verantwortung",
      "DO (AP)",
      "AO (AQ)",
      "DI (AR)",
      "AI (AS)",
    ],
    rows: [],
  };
  const alarms: HandoverSheet = {
    name: "Alarme",
    columns: [
      "Object Name",
      "Alarmdefinition AN",
      "Low_Limit",
      "High_Limit",
      "Einheit",
      "Meldeklasse",
      "Bezeichnung B3",
      "Ereigniskategorie B3",
    ],
    rows: [],
  };
  const devices = new Map(source.devices.map((d) => [d.row.id, d]));
  const targets = new Map<string, FunctionDevice>(
    source.devices.map(({ name, row }) => [
      row.id,
      { id: row.id, name, version: row.version, points: [] },
    ]),
  );
  const classes = new Map(source.alarms.map((a) => [a.catalogId + "/" + a.number, a]));
  const unitIssues: Array<{ id: string; label: string }> = [];
  const needs = source.objects.map(({ row: p, deviceName }) => {
    const device = devices.get(p.fieldDeviceId);
    targets.get(p.fieldDeviceId)?.points.push({ id: p.id, name: p.objectName, version: p.version });
    const { low, high, unit, conflict, measurementRange, notification } = handoverAlarm(p);
    if (conflict && p.alarmDefinition?.trim()) {
      unitIssues.push({ id: p.id, label: p.objectName });
    }
    const entry =
      notification === null
        ? undefined
        : classes.get(device?.row.catalogVersionId + "/" + notification);
    objects.rows.push(
      handoverRow(p.id, p.objectName, [
        p.objectName,
        deviceName,
        p.type,
        objectAddress(p.type, p.address),
        p.instanceNumber,
        p.description,
        p.stateText,
        p.refObject,
        p.unit,
        measurementRange,
        p.size,
        p.bmk,
        p.remark,
        p.gmsVisible ? "Ja" : "Nein",
        p.responsibility,
        p.hwDo,
        p.hwAo,
        p.hwDi,
        p.hwAi,
      ]),
    );
    alarms.rows.push(
      handoverRow(p.id, p.objectName, [
        p.objectName,
        p.alarmDefinition,
        low,
        high,
        unit,
        notification,
        entry?.name,
        entry?.category,
      ]),
    );
    return {
      id: p.id,
      name: p.objectName,
      description: p.description,
      counts: { DO: p.hwDo, AO: p.hwAo, DI: p.hwDi, AI: p.hwAi },
    };
  });
  const functions = handoverFunctions(source.functions?.items ?? [], source.blocks, [
    ...targets.values(),
  ]);
  return {
    objects,
    alarms,
    functions,
    unitIssues,
    ...handoverIo(needs, source.hardware?.modules ?? [], source.expired),
  };
}

/** FA-814 · Nur verknüpfte Fundstellen dieses Controllers. Schätzungen erzeugen keine Kanäle. */
function signalSheet(source: HandoverSource) {
  const sheet: HandoverSheet = {
    name: "Signale",
    columns: [
      "Feldgerät",
      "Plan",
      "Plannummer",
      "Index",
      "Seite",
      "Position",
      "Plan-BMK",
      "Funktion",
      "Signalart",
      "Kommunikation",
      "Abweichungen",
    ],
    rows: [],
  };
  const devices = new Map(
    source.devices.map((d) => [d.row.id, { id: d.row.id, name: d.name, objects: [] }]),
  );
  const series = new Map(source.plans.map((p) => [p.id, p.seriesId]));
  const { occurrences } = projectPlanSummary(
    source.plans.map((p) => ({
      planId: p.id,
      title: p.title,
      index: p.index,
      number: p.number,
      status: "active",
      positions: p.positions.map((pos) => ({ ...pos, device: devices.get(pos.deviceId) ?? null })),
    })),
  );
  const issues: Array<{ id: string; label: string; message: string }> = [];
  const linked = new Set<string>();
  for (const o of occurrences) {
    linked.add(o.deviceId);
    const label = [o.deviceName, o.number || o.title, o.ordinal].join(" · ");
    const id = JSON.stringify([series.get(o.planId), o.positionId, o.deviceId]);
    if (o.conflicts.length) {
      issues.push({ id, label, message: o.conflicts.join(", ") });
    }
    sheet.rows.push(
      handoverRow(id, label, [
        o.deviceName,
        o.title,
        o.number,
        o.index,
        o.page,
        o.ordinal,
        o.bmk,
        o.label,
        o.signal,
        o.communication,
        o.conflicts.join(", ") || "–",
      ]),
    );
  }
  for (const d of source.devices) {
    if (!linked.has(d.row.id)) {
      issues.push({ id: d.row.id, label: d.name, message: "Keine bestätigte Planposition" });
      sheet.rows.push(
        handoverRow(d.row.id, d.name, [
          d.name,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          "Keine bestätigte Planposition",
        ]),
      );
    }
  }
  return { sheet, issues };
}
export function handoverSheets(input: HandoverSource): Array<HandoverSheet> {
  const source = {
    ...input,
    devices: [...input.devices].sort(
      (a, b) => sortByName(a.name, b.name) || sortByName(a.row.id, b.row.id),
    ),
    objects: [...input.objects].sort((a, b) => sortByName(a.row.objectName, b.row.objectName)),
  };
  const { units, devices } = deviceSheets(source);
  const { objects, alarms, functions, points, channels, missing, channelIssues, unitIssues } =
    pointSheets(source);
  const { sheet: signals, issues } = signalSheet(source);
  const open: HandoverSheet = {
    name: "Offene Punkte",
    columns: ["Quelle", "Bezug", "Befund", "Hinweis"],
    rows: [],
  };
  function issue(group: string, id: string, label: string, problem: string, hint = "–") {
    open.rows.push(handoverRow(group + "/" + id, label, [group, label, problem, hint]));
  }
  for (const p of source.cases) {
    issue("Planrevision", p.id, p.plan, p.label, p.note || "Zurückstellung klären");
  }
  for (const c of source.comments) {
    issue("Kommentar", c.id, c.target, c.text);
  }
  for (const f of functions.open) {
    issue("Funktion", f.id, f.label, f.problem);
  }
  if (!functions.sheet.rows.length) {
    issue("Funktion", "empty", "SPS", "Kein Funktionsbeschrieb erfasst.");
  }
  for (const p of issues) {
    issue("Plan", p.id, p.label, p.message);
  }
  for (const p of source.plans) {
    const counts = new Map<string, number>();
    for (const q of p.questions) {
      const index = counts.get(q.identity) ?? 0;
      counts.set(q.identity, index + 1);
      issue(
        "Planfrage",
        JSON.stringify([p.seriesId, q.identity, index]),
        [p.number || p.title, p.index, q.page ? "Seite " + q.page : ""].filter(Boolean).join(" · "),
        q.message,
      );
    }
  }
  for (const f of unitIssues) {
    issue("Alarm", f.id, f.label, "Einheiten in AN und am Objekt prüfen. Grenzen bleiben offen.");
  }
  for (const { id, label } of missing) {
    issue("I/O", id, label, "Anschluss offen.");
  }
  for (const f of channelIssues) {
    issue("Kanal", f.id, f.label, f.message);
  }
  const byObject = new Map(source.objects.map((o) => [o.row.objectName, o.row.id]));
  const byDevice = new Map(source.devices.map((d) => [d.name, d.row.id]));
  const counts = new Map<string, number>();
  for (const { rule, severity, target, message, hint } of source.findings) {
    const label = [
      target.objectName ||
        target.fieldDevice ||
        target.plant ||
        target.cabinet ||
        target.controller ||
        "SPS",
      target.field,
    ]
      .filter(Boolean)
      .join(" · ");
    const key = JSON.stringify([
      rule,
      (target.objectName && byObject.get(target.objectName)) ||
        (target.fieldDevice && byDevice.get(target.fieldDevice)) ||
        label,
      target.field,
    ]);
    const i = counts.get(key) ?? 0;
    counts.set(key, i + 1);
    issue(rule, key + "/" + i, label, impact[severity] + " · " + message, hint);
  }
  open.rows.sort((a, b) => sortByName(a.id, b.id));
  return [units, devices, objects, signals, points, channels, alarms, functions.sheet, open];
}
