import type { AcceptanceView, CaseLine, DecisionInput } from "../../api/acceptance-queries.ts";
import { defectLevels, defectStages } from "@infralink/domain";

export type Edit =
  | { action: "approve" | "report" }
  | { action: keyof CaseLine["actions"]; line: CaseLine };
export const actionTitle = {
  approve: "Prüfkriterien freigeben",
  report: "Mangel melden",
  assess: "Mangel einstufen",
  ready: "Behebung melden",
  resolve: "Nachprüfung bestätigen",
  waive: "Einzelentscheid begründen",
} as const satisfies Record<DecisionInput["action"], string>;

export function sourceName(view: AcceptanceView, id: string) {
  const source = view.sources.find((s) => s.id === id);
  return source
    ? "v" + source.version + " · " + source.name + " · " + source.projectName
    : "Übergabe nicht verfügbar";
}
function dateText(value: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString("de-CH", { timeZone: "Europe/Zurich" });
}
export function stamp(entry: { at: string; author: string }) {
  return (
    entry.author +
    " · " +
    new Date(entry.at).toLocaleString("de-CH", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/Zurich",
    })
  );
}
export function assignment(item: CaseLine["item"]) {
  return [item.responsible?.name, item.due ? "bis " + dateText(item.due) : ""]
    .filter(Boolean)
    .join(" · ");
}
export function description(item: CaseLine["item"]) {
  return [
    item.severity ? defectLevels[item.severity] : null,
    defectStages[item.stage],
    assignment(item),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function openLabel(count: number) {
  return count === 1 ? "1 offener Fall" : count + " offene Fälle";
}
export function caseCount(view: AcceptanceView) {
  const holds = view.blocked === 1 ? "1 Sperrgrund" : view.blocked + " Sperrgründe";
  return [view.accepted ? null : holds, openLabel(view.open), view.overdue + " überfällig"]
    .filter(Boolean)
    .join(" · ");
}
