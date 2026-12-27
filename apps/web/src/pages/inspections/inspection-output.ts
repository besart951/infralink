import { inspectionStates, inspectionKinds } from "@infralink/domain";
import type { InspectionEntry } from "@infralink/domain";
import type { ExportSheet } from "../../exports/tabular.ts";
import type { Paragraph } from "../../exports/document.ts";
import { downloadBlob } from "../../exports/download.ts";
import type { InspectionView } from "../../api/inspection-queries.ts";

const result = (e: InspectionEntry | null) => [
  inspectionStates[e?.outcome ?? "open"],
  e?.note || null,
  e?.version ?? null,
  e?.author ?? null,
  e?.by ?? null,
  e?.at ?? null,
  e?.photoId ?? null,
];

export function inspectionSheets(view: InspectionView): Array<ExportSheet> {
  const { source, counts } = view;
  const names = new Map(view.rows.map((row) => [row.key, row.label]));
  const columns = [
    "Ergebnis",
    "Kommentar",
    "Prüfstand",
    "Prüfperson",
    "Konto-ID",
    "Zeit UTC",
    "Foto-ID",
  ];
  return [
    {
      name: "Übersicht",
      columns: ["Merkmal", "Stand"],
      rows: [
        ["Projekt", source.projectName],
        ["SPS", source.controllerName],
        ["Übergabe", source.name + " · v" + source.version],
        [
          "Grundlage",
          source.revisionNumber === null
            ? "Benannter Stand"
            : "SPS-Revision " + source.revisionNumber,
        ],
        ["Übergabe UTC", source.savedAt],
        ["Übergabe-ID", source.id],
        ["Protokoll", "Prüfstand v" + view.version],
        ["Prüfpunkte", view.total],
        ["Ungeprüft", counts.open],
        ["Bestanden", counts.passed],
        ["Nicht bestanden", counts.failed],
        ["Blockiert", counts.blocked],
        [
          "Verfahren",
          "Manuelle Prüfung vor Ort. Ergebnisse je Prüfpunkt, keine automatische Abnahme.",
        ],
        ["Belege", "Fotos über die Foto-ID im berechtigten Verlauf aufrufen."],
        [
          "Anzahl",
          "Nur zusammenhängende ungeprüfte Anschlüsse sind gegebenenfalls zusammengefasst.",
        ],
      ],
    },
    {
      name: "Prüfpunkte",
      columns: ["Prüfpunkt", "Art", "Angaben", "Erwartet", "Anzahl", ...columns, "Bezug"],
      rows: view.rows.map((r) => [
        r.label,
        inspectionKinds[r.kind],
        r.detail,
        r.expected,
        r.quantity,
        ...result(r.latest),
        r.key,
      ]),
    },
    {
      name: "Verlauf",
      columns: ["Prüfpunkt", ...columns, "Bezug"],
      rows: view.entries.map((e) => [names.get(e.key) ?? e.key, ...result(e), e.key]),
    },
  ];
}
export function inspectionText(view: InspectionView) {
  const [summary, checklist, history] = inspectionSheets(view);
  const lines: Array<Paragraph> = [
    { kind: "title", text: "Inbetriebnahme · " + view.source.controllerName },
  ];
  for (const row of summary?.rows ?? []) {
    lines.push({ kind: "body", text: row.join(" · ") });
  }
  lines.push({ kind: "heading", text: "Prüfpunkte" });
  for (const [
    label,
    kind,
    detail,
    expected,
    qty,
    state,
    note,
    version,
    author,
  ] of checklist?.rows ?? []) {
    lines.push(
      { kind: "label", text: [kind, label, state].join(" · ") },
      {
        kind: "body",
        text: [
          detail,
          expected && "Erwartet · " + expected,
          qty !== 1 && "Anzahl " + qty,
          version && "v" + version,
          author,
          note,
        ]
          .filter(Boolean)
          .join(" · "),
      },
    );
  }
  if (history?.rows.length) {
    lines.push({ kind: "heading", text: "Verlauf und Belege" });
    for (const [label, state, note, version, author, by, at, id] of history.rows) {
      lines.push(
        { kind: "label", text: ["v" + version, label, state].join(" · ") },
        {
          kind: "body",
          text: [at, author, by, note, id && "Foto " + id].filter(Boolean).join(" · "),
        },
      );
    }
  }
  return lines;
}
export async function saveProtocol(view: InspectionView, format: "pdf" | "xlsx") {
  const pdf = format === "pdf";
  const bytes = pdf
    ? await (await import("../../exports/document.ts")).pdfFile(inspectionText(view))
    : await (await import("../../exports/tabular.ts")).stableWorkbook(inspectionSheets(view));
  const type = pdf
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const name = [
    view.source.controllerName,
    "Übergabe",
    view.source.version,
    view.source.id.slice(0, 8),
    "Prüfung",
    view.version,
  ].join("-");
  downloadBlob(new Blob([new Uint8Array(bytes)], { type }), name + "." + format);
}
