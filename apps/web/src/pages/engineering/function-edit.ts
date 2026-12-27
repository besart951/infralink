import { functionTargetText, functionSections } from "@infralink/domain";
import type { FunctionBlock, FunctionItem } from "@infralink/domain";
import { compareFields } from "../../drafts/merge-fields.ts";
import type { Decisions } from "../../drafts/merge-fields.ts";
import type { Report } from "../../api/function-queries.ts";
import type { Paragraph } from "../../exports/document.ts";

export function functionDocument(report: Report, blocks: Array<FunctionBlock>) {
  const sections = functionSections(report.items, blocks);
  const open = sections.reduce((n, s) => n + s.open.length, 0);
  const lines: Array<Paragraph> = [
    { kind: "title", text: "Funktionsbeschrieb" },
    { kind: "body", text: report.projectName + ", SPS " + report.controllerName },
    {
      kind: "body",
      text:
        "Stand v" +
        report.version +
        " vom " +
        new Date(report.savedAt).toLocaleString("de-CH", { timeZone: "Europe/Zurich" }) +
        " (Zürich)",
    },
    {
      kind: "body",
      text: sections.length ? functionCounts(sections.length, open) : "Keine Funktionen erfasst.",
    },
  ];
  for (const [i, s] of sections.entries()) {
    lines.push({ kind: "heading", text: i + 1 + ". " + s.name });
    for (const f of s.fields) {
      lines.push({ kind: "label", text: f.label }, { kind: "body", text: f.value });
    }
  }
  return lines;
}
export function mergeFunctions(
  base: Array<FunctionItem>,
  mine: Array<FunctionItem>,
  theirs: Array<FunctionItem>,
  blocks: Array<FunctionBlock>,
  decisions: Decisions = {},
) {
  const { field, rows, summary } = compareFields(decisions);
  const releases = new Map(blocks.map((b) => [b.id, b]));
  const order = new Map(
    [...new Set([...mine, ...theirs, ...base].map((x) => x.id))].map((id, i) => [id, i + 1]),
  );
  const name = (item: FunctionItem) =>
    order.get(item.id) + ". " + (releases.get(item.blockId)?.definition.name ?? "Funktion");
  const describe = (item: FunctionItem) =>
    [
      name(item),
      item.text,
      ...item.parameters.map((p) => p.value),
      ...item.references.map((r) => functionTargetText(r.target)),
    ].join(" · ");
  const items = rows(
    "item",
    { base, mine, theirs },
    name,
    describe,
    (path, { base: a, mine: b, theirs: c }) => {
      if (a.blockId !== b.blockId || a.blockId !== c.blockId) {
        return field(path, name(a), { base: a, mine: b, theirs: c }, describe);
      }
      const block = releases.get(a.blockId);
      const prefix = name(a) + " · ";
      return {
        id: a.id,
        blockId: a.blockId,
        text: field(path + "/text", prefix + "Beschreibung", {
          base: a.text,
          mine: b.text,
          theirs: c.text,
        }),
        parameters: a.parameters.map((p, i) => ({
          id: p.id,
          value: field(
            path + "/p/" + p.id,
            prefix + (block?.definition.parameters[i]?.label ?? "Parameter"),
            {
              base: p.value,
              mine: b.parameters[i]?.value ?? "",
              theirs: c.parameters[i]?.value ?? "",
            },
          ),
        })),
        references: a.references.map((r, i) => ({
          id: r.id,
          target: field(
            path + "/r/" + r.id,
            prefix + (block?.definition.references[i]?.label ?? "Bezug"),
            {
              base: r.target,
              mine: b.references[i]?.target ?? null,
              theirs: c.references[i]?.target ?? null,
            },
            functionTargetText,
          ),
        })),
      };
    },
    (item) =>
      1 +
      item.parameters.filter((p) => p.value).length +
      item.references.filter((r) => r.target).length,
  );
  return { items, ...summary() };
}

export function functionCounts(count: number, open: number) {
  return (
    count +
    (count === 1 ? " Funktion, " : " Funktionen, ") +
    open +
    (open === 1 ? " offene Angabe" : " offene Angaben")
  );
}
