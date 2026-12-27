import { articleName, parseQuantity, materialStageLabels as stages } from "@infralink/domain";
import type { Article, MaterialLine, MaterialIssue } from "@infralink/domain";
import type { MaterialReport } from "../../api/material-queries.ts";
import { compareFields } from "../../drafts/merge-fields.ts";
import type { Decisions } from "../../drafts/merge-fields.ts";
import { replaceEqualDeep } from "@tanstack/react-query";

export const problemText = {
  SOURCE: "Quelle fehlt oder ist geändert. Bitte erneut wählen.",
  MANUAL: "Manuelle Mengen brauchen einen Vermerk und dürfen keine Quelle haben.",
  STAGE: "Eine offene Planposition darf nur geschätzt werden.",
  QUANTITY:
    "Menge und Zubehör müssen zwischen 0.001 und 999'999.999 liegen und dürfen höchstens drei Nachkommastellen haben.",
  DUPLICATE: "Diese Quelle hat den gewählten Artikel bereits. Die Menge in einer Zeile erfassen.",
  ARTICLE: "Bitte eine Artikelfassung wählen.",
  ACCESSORY: "Zubehör gehört nicht zur gewählten Artikelfassung.",
  ALTERNATIVE: "Bitte eine freigegebene Alternative wählen.",
} satisfies Record<MaterialIssue["code"], string>;

export type FormLine = Omit<MaterialLine, "quantity"> & { amount: string };
export type MaterialForm = { name: string; lines: Array<FormLine> };
export function toForm(report: MaterialReport | null): MaterialForm {
  return {
    name: report?.name ?? "",
    lines: (report?.lines ?? []).map(({ quantity, ...rest }) => ({
      ...rest,
      amount: String(quantity / 1000),
    })),
  };
}
export function toLines(form: MaterialForm): Array<MaterialLine> {
  return form.lines.map(({ amount, ...line }) => ({
    ...line,
    quantity: parseQuantity(amount) ?? 0,
  }));
}
const label = ({ source, stage }: Pick<FormLine, "source" | "stage">) =>
  [stages[stage], source?.label, source ? "v" + source.version : null].filter(Boolean).join(" · ");
const ref = ({ stage, source }: FormLine) => ({ stage, source });
const parts = ({ articleId, choiceId, accessories }: FormLine) => ({
  articleId,
  choiceId,
  accessories,
});
function sameAssignment(a: FormLine, b: FormLine) {
  const first = { ...ref(a), ...parts(a) };
  return replaceEqualDeep(first, { ...ref(b), ...parts(b) }) === first;
}
export function mergeMaterials(
  base: MaterialForm,
  mine: MaterialForm,
  theirs: MaterialForm,
  articles: Array<Article>,
  decisions: Decisions = {},
) {
  const { field, rows, summary } = compareFields(decisions);
  const names = new Map(articles.map((a) => [a.id, articleName(a)]));
  const describe = (p: ReturnType<typeof parts>) =>
    [
      names.get(p.articleId) ?? "Artikel offen",
      p.choiceId ? "Ersatz " + names.get(p.choiceId) : null,
      ...p.accessories.map((id) => "Zubehör " + names.get(id)),
    ]
      .filter(Boolean)
      .join(" · ");
  const name = (l: FormLine) => label(l) + " · " + describe(l);
  const show = (l: FormLine) => [name(l), l.amount, l.note].join(" · ");
  const lines = rows(
    "position",
    { base: base.lines, mine: mine.lines, theirs: theirs.lines },
    name,
    show,
    (key, { base: a, mine: b, theirs: c }) => {
      const prefix = name(a) + " · ";
      if (!sameAssignment(a, b) || !sameAssignment(a, c)) {
        return field(key, prefix + "Zuordnung", { base: a, mine: b, theirs: c }, show);
      }
      return {
        ...a,
        amount: field(key + "/amount", prefix + "Menge", {
          base: a.amount,
          mine: b.amount,
          theirs: c.amount,
        }),
        note: field(key + "/note", prefix + "Vermerk", {
          base: a.note,
          mine: b.note,
          theirs: c.note,
        }),
      };
    },
  );
  const title = field("name", "Bezeichnung", {
    base: base.name,
    mine: mine.name,
    theirs: theirs.name,
  });
  return { value: { name: title, lines }, ...summary() };
}
