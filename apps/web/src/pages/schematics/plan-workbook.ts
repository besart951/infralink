import { airflowBalance, centralFlows, HW_POINTS, planIo, planQuestions } from "@infralink/domain";
import writeXlsxFile from "write-excel-file/browser";
import type { Row, SheetData } from "write-excel-file/browser";
import type { LinkedDevice, PlanData } from "../../api/plan-queries.ts";
import { normalizeExcelWorkbook } from "../../exports/tabular.ts";
import { positionStatus, refNumber } from "./plan-edit.ts";
import { caseState, revisionState } from "./plan-review.ts";

function sheet(name: string, columns: Array<string>, rows: SheetData) {
  const headings: Row = columns.map((value) => ({
    value,
    fontWeight: "bold",
    bottomBorderStyle: "thin",
    backgroundColor: "#155E75",
    textColor: "#FFFFFF",
  }));
  return {
    sheet: name,
    data: [headings, ...rows],
    stickyRowsCount: 1,
    stickyColumnsCount: 1,
    columns: columns.map((title, i) => {
      const width = rows.reduce(
        (length, r) => Math.max(length, String(r[i] ?? "").length),
        title.length,
      );
      return { width: Math.max(10, Math.min(width + 4, 65)) };
    }),
  };
}

/** FA-807 · Keine Formeln aus unkontrollierten Plantexten, keine Daten in B5 oder EDE übertragen. */
export async function planWorkbook(plan: PlanData) {
  const { drawing, links } = plan;
  const io = planIo(
    drawing.positions,
    links.map((l) => l.device),
  );
  const matches = new Map(links.map((l) => [l.positionId, l]));
  const locations: SheetData = [];
  const zoneNames = new Map(drawing.zones.map((z) => [z.id, z.name]));
  const rooms = new Map(drawing.rooms.map((r, i) => [r.id, refNumber(i)]));
  const zones = new Map(drawing.zones.map((z, i) => [z.id, refNumber(i)]));
  const numbers = new Map(drawing.positions.map((p, i) => [p.id, refNumber(i)]));
  const grouped = new Map<string, { device: LinkedDevice; numbers: Array<string> }>();
  const positions: SheetData = [],
    questions: SheetData = [];
  for (const [i, p] of drawing.positions.entries()) {
    const link = matches.get(p.id);
    const device = link?.device;
    if (link) {
      locations.push([
        refNumber(i),
        p.page,
        p.bmk,
        p.zoneId ? zoneNames.get(p.zoneId) : null,
        link.device?.name ?? "Nicht verfügbar",
        link.device?.bmk ?? null,
        link.device?.version ?? null,
        link.device?.templatePattern ?? null,
        link.device?.templateVersion ?? null,
        link.confirmedAt,
        link.confirmedBy ?? null,
        link.kind === "create" ? "Angelegt" : "Verknüpft",
      ]);
    }
    const status = positionStatus(device);
    const id = refNumber(i);
    if (device) {
      const group = grouped.get(device.id);
      if (group) {
        group.numbers.push(id);
      } else {
        grouped.set(device.id, { device, numbers: [id] });
      }
    } else {
      questions.push([
        p.page,
        id,
        device === null
          ? "Gerät im Projekt nicht mehr verfügbar"
          : "Zuordnung und Funktion bestätigen",
      ]);
    }
    positions.push([
      id,
      p.page,
      status,
      p.label,
      p.bmk,
      p.zoneId ? zones.get(p.zoneId) : null,
      p.signal || "offen",
      p.communication || "offen",
      p.source?.symbol ?? "Manuell",
      Math.round(p.x * 10_000) / 100 + " %",
      Math.round(p.y * 10_000) / 100 + " %",
      ...HW_POINTS.map((k) => p.estimate[k]),
      device?.name ?? null,
      p.note,
    ]);
  }
  for (const q of planQuestions(drawing)) {
    questions.push([q.page, q.positionId ? numbers.get(q.positionId) : null, q.message]);
  }
  for (const c of plan.cases) {
    questions.push([
      null,
      c.targetId ? numbers.get(c.targetId) : null,
      [c.label, caseState[c.action], c.note].filter(Boolean).join(" · "),
      c.origin,
      c.previousId,
    ]);
  }
  const zoneRows: SheetData = drawing.zones.map((z, i) => {
    const members = drawing.positions.filter((p) => p.zoneId === z.id);
    const room = drawing.rooms.find((r) => r.id === z.roomId);
    return [
      refNumber(i),
      z.name,
      z.roomId ? rooms.get(z.roomId) : null,
      room?.name,
      members.length,
      members.map((p) => numbers.get(p.id)).join(", "),
    ];
  });
  const devices: SheetData = [],
    objects: SheetData = [],
    plants = new Map<string, Row>();
  for (const { device: d, numbers: marks } of grouped.values()) {
    const plant = d.buildingGroup + " " + String(d.plantCode).padStart(4, "0");
    plants.set(d.controllerId + d.plantId, [
      plant,
      d.plantName,
      d.controllerLetter,
      d.controllerDescription,
    ]);
    const hw = planIo([], [d]).confirmed;
    devices.push([
      d.name,
      marks.join(", "),
      plant,
      d.controllerLetter,
      d.systemPart,
      d.roomNumber,
      d.bmk,
      d.templatePattern,
      d.templateVersion,
      d.projectTemplateId ? "Projekt" : "Katalog",
      d.objects.length,
      ...HW_POINTS.map((k) => hw[k]),
    ]);
    for (const o of d.objects) {
      objects.push([
        o.objectName,
        d.name,
        o.description,
        o.type,
        o.address,
        o.unit,
        o.bmk,
        ...HW_POINTS.map((k) => o.hwPoints[k]),
        o.origin === "template" ? "Vorlage" : "Ergänzung",
      ]);
    }
  }
  const airflow: SheetData = [];
  for (const [i, header] of drawing.pages.entries()) {
    const onPage = drawing.rooms.filter((r) => r.page === i + 1);
    const b = airflowBalance(onPage, header.capacity);
    const capacity = centralFlows(header.capacity);
    for (const [title, flow, value] of [
      ["Zuluft", b.supply, capacity.supply],
      ["Abluft", b.extract, capacity.extract],
    ] as const) {
      airflow.push([
        i + 1,
        title,
        onPage.length ? flow.total : null,
        flow.missing,
        value,
        flow.difference,
      ]);
    }
  }
  const blob = await writeXlsxFile([
    sheet(
      "Planungsstand",
      ["InfraLink · Prüfausgabe", "Wert"],
      [
        ["Quelle", plan.fileName],
        ["Plan-ID", plan.id],
        ["Stand", plan.version],
        ["Revisionsindex", plan.revision.index],
        ["Planreihe", plan.revision.seriesId],
        ["Zeitpunkt (UTC)", plan.revision.updatedAt],
        ["Plannummer", plan.revision.number],
        ["Status", revisionState[plan.revision.status]],
        ["Seiten", drawing.pages.length],
        ["Planpositionen", positions.length],
        ["Regelzonen", zoneRows.length],
        ["Bestätigte Feldgeräte", io.devices],
        ["BACnet-Objekte", io.objects],
        ["Hinweis", "Planpositionen und Regelzonen sind Vorschläge, keine B5- oder EDE-Freigabe."],
        ["I/O", "Leere Schätzung bedeutet unbekannt. Bestätigt je Feldgerät einmal."],
      ],
    ),
    sheet(
      "Positionen",
      [
        "Nr.",
        "Seite",
        "Stand",
        "Funktion",
        "Plan-BMK",
        "Zone",
        "Signalart",
        "Kommunikation",
        "Quelle",
        "X",
        "Y",
        ...HW_POINTS.map((k) => "Schätzung " + k),
        "Feldgerät",
        "Klärfall",
      ],
      positions,
    ),
    sheet(
      "Räume",
      ["Nr.", "Seite", "Planraum", "Zuluft m³/h", "Abluft m³/h", "Zonen"],
      drawing.rooms.map((r, i) => [
        refNumber(i),
        r.page,
        r.name,
        r.supply,
        r.extract,
        drawing.zones
          .filter((z) => z.roomId === r.id)
          .map((z) => zones.get(z.id))
          .join(", "),
      ]),
    ),
    sheet(
      "Regelzonen",
      ["Nr.", "Regelzone", "Raum-Nr. im Plan", "Planraum", "Anzahl Positionen", "Positionen"],
      zoneRows,
    ),
    sheet(
      "Luftbilanz",
      ["Seite", "Strom", "Erfasst m³/h", "Offene Werte", "Zentrale m³/h", "Differenz m³/h"],
      airflow,
    ),
    sheet(
      "Fundstellen",
      [
        "Position",
        "Seite",
        "Plan-BMK",
        "Regelzone",
        "Feldgerät",
        "Geräte-BMK",
        "Gerätestand",
        "Vorlage",
        "Vorlagenversion",
        "Bestätigt (UTC)",
        "Durch",
        "Zuordnung",
      ],
      locations,
    ),
    sheet("Anlagen", ["Nummer", "Anlage", "SPS", "Beschreibung SPS"], [...plants.values()]),
    sheet(
      "Feldgeräte",
      [
        "Feldgerät",
        "Positionen",
        "Anlage",
        "SPS",
        "Anlageteil",
        "Raum-Nr. bestätigt",
        "BMK",
        "Vorlage",
        "Version",
        "Quelle",
        "Objekte",
        ...HW_POINTS,
      ],
      devices,
    ),
    sheet(
      "Datenpunkte",
      [
        "Object Name",
        "Feldgerät",
        "Description",
        "Typ",
        "Adresse",
        "Einheit",
        "BMK",
        ...HW_POINTS,
        "Herkunft",
      ],
      objects,
    ),
    sheet(
      "I-O",
      ["I/O im Plan", ...HW_POINTS],
      [
        ["Schätzung · bekannte Werte", ...HW_POINTS.map((k) => io.estimated[k])],
        ["Offene Schätzwerte", ...HW_POINTS.map((k) => io.missing[k])],
        ["Bestätigt", ...HW_POINTS.map((k) => io.confirmed[k])],
      ],
    ),
    sheet(
      "Klärfälle",
      ["Seite", "Position", "Frage", "Ausgangsplan", "Ausgangsposition"],
      questions,
    ),
  ]).toBlob();
  return normalizeExcelWorkbook(blob);
}
