import { assertNever } from "./values.ts";
export const MATERIAL_STAGES = ["estimated", "confirmed", "manual"] as const;
export type MaterialStage = (typeof MATERIAL_STAGES)[number];
export const MATERIAL_SOURCES = ["device", "module", "plan"] as const;
export type SourceKind = (typeof MATERIAL_SOURCES)[number];
export type MaterialSource = {
  kind: SourceKind;
  id: string;
  label: string;
  version: number;
  controllerId: string | null;
};
export type ArticleDefinition = {
  manufacturer: string;
  model: string;
  number: string;
  unit: string;
  datasheet: string;
  supplier: string;
  priceReference: string;
  accessories: Array<{ articleId: string; quantity: number }>;
  alternatives: Array<string>;
};
export type Article = {
  id: string;
  familyId: string;
  version: number;
  definition: ArticleDefinition;
};
export type MaterialLine = {
  id: string;
  articleId: string;
  choiceId: string | null;
  accessories: Array<string>;
  quantity: number;
  source: MaterialSource | null;
  stage: MaterialStage;
  note: string;
};
export type MaterialTotal = {
  article: Article;
  estimated: number;
  confirmed: number;
  manual: number;
};
export type MaterialEntry = {
  lineId: string;
  article: Article;
  stage: MaterialStage;
  quantity: number;
  accessory: boolean;
  source: MaterialSource | null;
  note: string;
};
export const MATERIAL_ERRORS = [
  "SOURCE",
  "MANUAL",
  "STAGE",
  "QUANTITY",
  "DUPLICATE",
  "ARTICLE",
  "ACCESSORY",
  "ALTERNATIVE",
] as const;
type MaterialError = (typeof MATERIAL_ERRORS)[number];
export type MaterialIssue = { lineId: string; code: MaterialError };

export const MAX_QUANTITY = 999_999_999;
const validQuantity = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= MAX_QUANTITY;
export function parseQuantity(text: string) {
  const valid = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!valid) {
    return null;
  }
  const amount = Number(valid[1]) * 1000 + Number((valid[2] ?? "").padEnd(3, "0"));
  return validQuantity(amount) ? amount : null;
}
export function articleName(a: Article) {
  const d = a.definition;
  return [d.manufacturer, d.number, d.model, "v" + a.version].join(" · ");
}
export function validArticle(
  def: ArticleDefinition,
  catalog: ReadonlyArray<Article>,
  familyId?: string,
) {
  if (
    !def.manufacturer.trim() ||
    !def.number.trim() ||
    !def.model.trim() ||
    !def.unit.trim() ||
    def.accessories.some((x) => !validQuantity(x.quantity))
  ) {
    return false;
  }
  const seen = new Set<string>();
  const known = new Map(catalog.map((a) => [a.id, a]));
  for (const id of [...def.alternatives, ...def.accessories.map((a) => a.articleId)]) {
    const found = known.get(id);
    if (!found || found.familyId === familyId || seen.has(found.familyId)) {
      return false;
    }
    seen.add(found.familyId);
  }
  return def.alternatives.every((id) => known.get(id)?.definition.unit === def.unit);
}
export function materialTargets(
  equipment: ReadonlyArray<MaterialSource>,
  plans: ReadonlyArray<{
    id: string;
    version: number;
    label: string;
    positions: ReadonlyArray<{ id: string; label: string }>;
    linked: ReadonlyArray<string>;
  }>,
): Array<MaterialSource> {
  const list = [...equipment];
  for (const plan of plans) {
    const linked = new Set(plan.linked);
    for (const p of plan.positions) {
      if (!linked.has(p.id)) {
        list.push({
          id: plan.id + "/" + p.id,
          label: plan.label + " · " + p.label,
          version: plan.version,
          kind: "plan",
          controllerId: null,
        });
      }
    }
  }
  return list;
}
export function sourceKey(s: MaterialSource) {
  return s.kind + "/" + s.id;
}
function same(s: MaterialSource, t: MaterialSource | undefined) {
  return (
    t?.id === s.id &&
    s.kind === t.kind &&
    s.controllerId === t.controllerId &&
    s.version === t.version &&
    s.label === t.label
  );
}
function validateSource(
  line: MaterialLine,
  targets: ReadonlyMap<string, MaterialSource>,
): MaterialError | null {
  const source = line.source;
  switch (line.stage) {
    case "manual":
      return source || !line.note.trim() ? "MANUAL" : null;
    case "estimated":
    case "confirmed":
      if (!source || !same(source, targets.get(sourceKey(source)))) {
        return "SOURCE";
      }
      return source.kind === "plan" && line.stage !== "estimated" ? "STAGE" : null;
    default:
      return assertNever(line.stage);
  }
}
function emptyTotal(article: Article): MaterialTotal {
  return { article, confirmed: 0, manual: 0, estimated: 0 };
}
function sorted(list: Iterable<MaterialTotal>) {
  return [...list].sort(
    (a, b) =>
      articleName(a.article).localeCompare(articleName(b.article), "de-CH", { numeric: true }) ||
      a.article.id.localeCompare(b.article.id),
  );
}
/** FA-819. Positive Tausendstel. Zubehör nur für die ausdrücklich gewählte Fassung. */
export function materialTakeoff(
  lines: ReadonlyArray<MaterialLine>,
  catalog: ReadonlyArray<Article>,
  targets: ReadonlyArray<MaterialSource>,
) {
  const articles = new Map(catalog.map((a) => [a.id, a]));
  const equipment = new Map(targets.map((s) => [sourceKey(s), s]));
  const issues: Array<MaterialIssue> = [];
  const totals = new Map<string, MaterialTotal>();
  const entries: Array<MaterialEntry> = [];
  const seen = new Set<string>(),
    ids = new Set<string>();
  for (const line of lines) {
    const fail = (code: MaterialError) => issues.push({ code, lineId: line.id });
    const sourceProblem = validateSource(line, equipment);
    if (sourceProblem) {
      fail(sourceProblem);
      continue;
    }
    if (!validQuantity(line.quantity)) {
      fail("QUANTITY");
      continue;
    }
    const primary = articles.get(line.articleId);
    if (!primary) {
      fail("ARTICLE");
      continue;
    }
    const article = line.choiceId === null ? primary : articles.get(line.choiceId);
    if (
      !article ||
      (line.choiceId !== null && !primary.definition.alternatives.includes(line.choiceId))
    ) {
      fail("ALTERNATIVE");
      continue;
    }
    const key = line.source ? JSON.stringify([sourceKey(line.source), article.familyId]) : null;
    if (ids.has(line.id) || (key && seen.has(key))) {
      fail("DUPLICATE");
      continue;
    }
    const main: MaterialEntry = {
      lineId: line.id,
      source: line.source,
      stage: line.stage,
      quantity: line.quantity,
      article,
      accessory: false,
      note: line.note,
    };
    const items = [main];
    const selected = new Set<string>();
    for (const id of line.accessories) {
      const extra = articles.get(id),
        part = article.definition.accessories.find((x) => x.articleId === id);
      if (!extra || !part || selected.has(id)) {
        fail("ACCESSORY");
        break;
      }
      selected.add(id);
      const product = BigInt(part.quantity) * BigInt(line.quantity);
      const quantity = Number(product / 1000n);
      if (product % 1000n !== 0n || !validQuantity(quantity)) {
        fail("QUANTITY");
        break;
      }
      items.push({ ...main, article: extra, accessory: true, quantity });
    }
    if (items.length !== 1 + line.accessories.length) {
      continue;
    }
    ids.add(line.id);
    if (key) {
      seen.add(key);
    }
    for (const item of items) {
      const total = totals.get(item.article.id) ?? emptyTotal(item.article);
      total[item.stage] += item.quantity;
      totals.set(item.article.id, total);
      entries.push(item);
    }
  }
  return { issues, entries, totals: sorted(totals.values()) };
}

/** Mengen je konkreter Fassung saldieren. Ein Fassungswechsel ergibt je einen Abgang und Zugang. */
export function materialDeltas(
  before: ReadonlyArray<MaterialTotal>,
  after: ReadonlyArray<MaterialTotal>,
) {
  const diffs = new Map<string, MaterialTotal>();
  for (const [list, factor] of [
    [before, -1],
    [after, 1],
  ] as const) {
    for (const row of list) {
      const key = row.article.id;
      const total = diffs.get(key) ?? emptyTotal(row.article);
      for (const stage of MATERIAL_STAGES) {
        total[stage] += factor * row[stage];
      }
      diffs.set(key, total);
    }
  }
  return sorted(diffs.values()).filter((r) => MATERIAL_STAGES.some((stage) => r[stage] !== 0));
}

export function hasNewerArticle(articles: ReadonlyArray<Article>, a: Article) {
  return articles.some((other) => other.familyId === a.familyId && other.version > a.version);
}

export function staleMaterialSources(
  lines: ReadonlyArray<MaterialLine>,
  targets: ReadonlyArray<MaterialSource>,
) {
  const byKey = new Map(targets.map((t) => [sourceKey(t), t]));
  return lines.filter((l) => l.source && !same(l.source, byKey.get(sourceKey(l.source)))).length;
}
