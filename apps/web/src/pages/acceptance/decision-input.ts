import { DEFECT_LEVELS, INSPECTION_KINDS, assertNever } from "@infralink/domain";
import type { DecisionInput } from "../../api/acceptance-queries.ts";
import type { Edit } from "./acceptance-display.ts";

export function decisionInput(
  selection: Edit,
  token: string,
  fields: FormData,
): DecisionInput | null {
  const text = (name: string) => String(fields.get(name) ?? "").trim();
  const note = text("note");
  switch (selection.action) {
    case "approve": {
      const kinds = INSPECTION_KINDS.filter((k) => fields.getAll("kinds").includes(k));
      if (!kinds.length) {
        return null;
      }
      return {
        token,
        action: "approve",
        sourceId: text("sourceId"),
        reference: text("reference"),
        kinds,
        allowMajor: fields.has("allowMajor"),
      };
    }
    case "report":
      return { token, action: "report", sourceId: text("sourceId"), title: text("title"), note };
    case "assess": {
      const severity = DEFECT_LEVELS.find((k) => k === text("severity"));
      if (!severity) {
        return null;
      }
      return {
        token,
        action: "assess",
        id: selection.line.item.id,
        severity,
        responsibleId: text("responsibleId") || null,
        due: text("due") || null,
        note,
      };
    }
    case "ready":
    case "resolve":
    case "waive":
      return { action: selection.action, token, id: selection.line.item.id, note };
    default:
      return assertNever(selection);
  }
}
