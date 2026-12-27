import { costChanges } from "@infralink/domain";
import type { CostResult, OfferView, PublicOffer } from "@infralink/domain";
import type { Estimate, Offer } from "../../api/cost-queries.ts";
import type { ExportSheet } from "../../exports/tabular.ts";
import type { Paragraph } from "../../exports/document.ts";
import { downloadBlob } from "../../exports/download.ts";
export const detailName = {
  total: "Nur Total",
  groups: "Gruppen",
  lines: "Positionen",
} satisfies Record<OfferView, string>;
const format = new Intl.NumberFormat("de-CH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export function chf(n: number | null) {
  return n === null ? "Offen" : "CHF " + format.format(n / 100);
}
export function stamp(at: string) {
  return new Date(at).toLocaleString("de-CH", {
    timeZone: "Europe/Zurich",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
const value = (amount: number | null) => (amount === null ? "Offen" : amount / 100);
export function totals(c: CostResult) {
  return [
    ["Kosten", c.net],
    ["Zuschlag", c.markup],
    ["Reserve", c.reserve],
    ["Marge", c.margin],
    ["Verkauf", c.total],
  ] as const;
}
export function resultSheets(c: CostResult): Array<ExportSheet> {
  return [
    {
      name: "Positionen",
      columns: ["Position", "Menge", "Einheit", "Kosten CHF", "Herkunft und Ansatz"],
      rows: c.lines.map((l) => [l.label, l.quantity / 1000, l.unit, value(l.cents), l.origin]),
    },
    {
      name: "Rechenweg",
      columns: ["Schritt", "CHF"],
      rows: totals(c).map(([name, amount]) => [name, value(amount)]),
    },
    ...(c.open.length
      ? [{ name: "Offen", columns: ["Klärung"], rows: c.open.map((t) => [t]) }]
      : []),
  ];
}
export function compareSheets(before: Estimate, after: Estimate): Array<ExportSheet> {
  const changes = costChanges(before.result, after.result);
  const first = totals(before.result);
  const columns = [
    "Bezeichnung",
    "v" + before.version + " CHF",
    "v" + after.version + " CHF",
    "Differenz CHF",
  ];
  return [
    {
      name: "Vergleich",
      columns,
      rows: totals(after.result).map(([label, current], i) => {
        const previous = first[i]?.[1] ?? null;
        return [
          label,
          value(previous),
          value(current),
          current === null || previous === null ? "Offen" : (current - previous) / 100,
        ];
      }),
    },
    {
      name: "Abweichungen",
      columns,
      rows: changes.rows.map((r) => [r.label, value(r.previous), value(r.current), value(r.delta)]),
    },
  ];
}
export function estimateSheets(e: Estimate, material: string, book: string): Array<ExportSheet> {
  const { input: i, counts: c } = e;
  return [
    {
      name: "Firmenintern",
      columns: ["Kalkulation", "Angabe"],
      rows: [
        ["Projekt", e.projectName],
        ["Kalkulation", e.name],
        ["Version", e.version],
        ["Autor", e.by],
        ["Zeitpunkt", stamp(e.at)],
        ["Stichtag", i.date],
        ["Modus", i.mode === "budget" ? "Budget" : "Detail"],
        ["Material", material],
        ["Preis- und Leistungsliste", book],
        ["Schätzmengen", i.includeEstimates ? "Mitgerechnet" : "Ausgeschlossen"],
        ["Feldgeräte", c.device],
        ["BACnet-Objekte", c.point],
        ["Funktionen", c.function],
        ["Zuschlag %", i.markup / 100],
        ["Reserve %", i.reserve / 100],
        ["Zielmarge %", i.margin / 100],
      ],
    },
    ...resultSheets(e.result),
  ];
}
export function publicRows(doc: PublicOffer): Array<ExportSheet> {
  if (doc.detail === "total") {
    return [];
  }
  if (doc.detail === "groups") {
    return [
      {
        name: "Gruppen",
        columns: ["Gruppe", "Angebot CHF"],
        rows: doc.rows.map((l) => [l.label, l.cents / 100]),
      },
    ];
  }
  if (doc.detail !== "lines") {
    return doc.detail satisfies never;
  }
  return [
    {
      name: "Positionen",
      columns: ["Leistung", "Menge", "Einheit", "Angebot CHF"],
      rows: doc.rows.map((l) => [
        l.label,
        l.quantity === null ? null : l.quantity / 1000,
        l.unit,
        l.cents / 100,
      ]),
    },
  ];
}
export function offerSheets(o: Offer): Array<ExportSheet> {
  const s = o.supplement;
  const rows: ExportSheet["rows"] = [
    ["Projekt", o.projectName],
    ["Anbieter", o.companyName],
    ["Offerte", o.title],
    ["Fassung", o.version],
    ["Freigabe", stamp(o.at)],
    ["Ausgabe", detailName[o.document.detail]],
  ];
  if (s) {
    rows.push(
      ["Basisofferte", "v" + s.version + " · " + s.title],
      ["Bisher CHF", s.total / 100],
      ["Differenz CHF", s.difference / 100],
    );
  }
  rows.push(["Gesamttotal CHF", o.document.total / 100]);
  return [
    { name: s ? "Nachtrag" : "Offerte", columns: ["Angabe", "Wert"], rows },
    ...publicRows(o.document),
  ];
}
export function offerParagraphs(o: Offer): Array<Paragraph> {
  const s = o.supplement;
  const out: Array<Paragraph> = [
    { kind: "title", text: (s ? "Nachtrag" : "Offerte") + " " + o.version + " · " + o.title },
    { kind: "heading", text: o.projectName },
    { kind: "body", text: o.companyName + " · Freigabe " + stamp(o.at) },
  ];
  if (s) {
    out.push(
      { kind: "label", text: "Basisofferte " + s.version + " · " + s.title },
      { kind: "body", text: "Bisher " + chf(s.total) + " · Differenz " + chf(s.difference) },
    );
  }
  for (const row of o.document.rows) {
    out.push({
      kind: "body",
      text: [
        row.label,
        row.quantity === null ? "" : [row.quantity / 1000, row.unit].join(" "),
        chf(row.cents),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  out.push({ kind: "heading", text: "Gesamttotal " + chf(o.document.total) });
  return out;
}
export async function workbook(sheets: Array<ExportSheet>, name: string) {
  const { stableWorkbook } = await import("../../exports/tabular.ts");
  const data = await stableWorkbook(sheets);
  downloadBlob(
    new Blob([new Uint8Array(data)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    name + ".xlsx",
  );
}
export async function customerFile(o: Offer, pdf: boolean) {
  const title = (o.supplement ? "Nachtrag-" : "Offerte-") + "v" + o.version;
  if (!pdf) {
    return workbook(offerSheets(o), title);
  }
  const { pdfFile } = await import("../../exports/document.ts");
  const bytes = await pdfFile(offerParagraphs(o));
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), title + ".pdf");
}
