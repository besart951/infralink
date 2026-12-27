import { articleName, materialDeltas, materialTakeoff } from "./materials.ts";
import type {
  Article,
  MaterialStage,
  MaterialSource,
  MaterialLine,
  MaterialTotal,
} from "./materials.ts";
type MaterialReport = {
  name: string;
  version: number;
  projectName: string;
  savedAt: string;
  totals: Array<MaterialTotal>;
  lines: Array<MaterialLine>;
};
type ExportSheet = {
  name: string;
  columns: Array<string>;
  rows: Array<Array<number | string | null>>;
};
export const materialStageLabels = {
  confirmed: "Bestätigt",
  estimated: "Geschätzt",
  manual: "Manuell",
} satisfies Record<MaterialStage, string>;
export const materialKindLabels = {
  device: "Feldgerät",
  module: "SPS-Modul",
  plan: "Planposition",
} satisfies Record<MaterialSource["kind"], string>;
const identity = (a: Article) => [
  a.definition.number,
  a.definition.manufacturer,
  a.definition.model,
  a.version,
  a.definition.unit,
];
const totals = (rows: MaterialReport["totals"]) =>
  rows.map((t) => [
    ...identity(t.article),
    t.estimated / 1000,
    t.confirmed / 1000,
    t.manual / 1000,
  ]);
/** Für einen gespeicherten Stand nur die damaligen Bezüge und Freigaben verwenden. */
export function materialSheets(
  report: MaterialReport,
  articles: Array<Article>,
  before?: MaterialReport | null,
): Array<ExportSheet> {
  const targets = report.lines.flatMap((l) => (l.source ? [l.source] : []));
  const { entries, issues } = materialTakeoff(report.lines, articles, targets);
  if (issues.length) {
    throw Error("Unvollständiger Materialstand.");
  }
  const head = ["Artikelnummer", "Hersteller", "Typ", "Fassung", "Einheit"];
  const columns = [...head, "Geschätzt", "Bestätigt", "Manuell"];
  const byId = new Map(articles.map((a) => [a.id, articleName(a)]));
  const sources = new Map(
    report.lines.map((l, i) => [
      l.id,
      {
        position: i + 1,
        original: byId.get(l.articleId),
        choice: l.choiceId ? byId.get(l.choiceId) : null,
      },
    ]),
  );
  const result: Array<ExportSheet> = [
    {
      name: "Material",
      columns: [...columns, "Lieferant", "Datenblatt", "Preisreferenz"],
      rows: totals(report.totals).map((r, i) => {
        const def = report.totals[i]?.article.definition;
        return [...r, def?.supplier || null, def?.datasheet || null, def?.priceReference || null];
      }),
    },
    {
      name: "Positionen",
      columns: [
        "Pos.",
        "Herkunft",
        "Bezug",
        "Quellversion",
        "Mengenart",
        "Zuordnung",
        ...head,
        "Menge",
        "Vermerk",
        "Ausgangsartikel",
        "Gewählte Alternative",
        "Quell-ID",
      ],
      rows: entries.map((e) => {
        const s = sources.get(e.lineId);
        return [
          s?.position ?? null,
          e.source ? materialKindLabels[e.source.kind] : "Manuell",
          e.source?.label ?? null,
          e.source?.version ?? null,
          materialStageLabels[e.stage],
          e.accessory ? "Zubehör" : "Hauptartikel",
          ...identity(e.article),
          e.quantity / 1000,
          e.note || null,
          s?.original ?? null,
          s?.choice ?? null,
          e.source?.id ?? null,
        ];
      }),
    },
  ];
  if (before) {
    result.push({
      name: "Mengenänderung",
      columns,
      rows: totals(materialDeltas(before.totals, report.totals)),
    });
  }
  result.push({
    name: "Stand",
    columns: ["Feld", "Wert"],
    rows: [
      ["Projekt", report.projectName],
      ["Stand", report.name],
      ["Version", report.version],
      ["Zeit (UTC)", report.savedAt],
      ["Vergleich ab", before ? "v" + before.version + " · " + before.name : null],
      ["Vorzeichen", before ? "Plus für Mehrmenge, Minus für Mindermenge." : null],
    ],
  });
  return result;
}
