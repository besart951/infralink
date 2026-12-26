import type { PlanData } from "../../api/plan-queries.ts";
export const caseState = {
  defer: "Offen",
  remove: "Entfallen",
  resolved: "Geklärt",
} as const satisfies Record<PlanData["cases"][number]["action"], string>;
export const revisionState = {
  active: "Aktuell",
  review: "In Prüfung",
  archived: "Archiviert",
} as const satisfies Record<PlanData["revision"]["status"], string>;
export const encodeTarget = (id: string) => "@" + id;
export const decodeTarget = (value: string) => (value.startsWith("@") ? value.slice(1) : null);
const revisionLabels = new Map(
  Object.entries({
    status: "Status der Revision",
    index: "Revisionsindex",
    cases: "Klärfälle",
    choices: "Entscheide beim Wechsel",
  }),
);
function decisionLabel(entry: unknown) {
  const item: unknown = typeof entry === "string" ? JSON.parse(entry) : entry;
  if (!item || typeof item !== "object") {
    return "Entscheid";
  }
  if ("previousId" in item && "action" in item) {
    const label = "label" in item ? String(item.label) : String(item.previousId);
    const action =
      item.action === "match"
        ? "Zugeordnet"
        : item.action === "defer"
          ? "Zurückgestellt"
          : item.action === "remove"
            ? "Entfallen"
            : "Geklärt";
    return [
      label + " · " + action,
      "targetId" in item && item.targetId ? "Ziel " + String(item.targetId) : null,
      "corrections" in item && item.corrections ? "Korrekturen einbezogen" : null,
      "link" in item && item.link ? "Gerät übernommen" : null,
      "note" in item ? String(item.note) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if ("key" in item && "select" in item) {
    return (
      describeField(String(item.key), {}) +
      " · " +
      (item.select === "prior"
        ? "Bisheriger Wert"
        : item.select === "revision"
          ? "Neue Revision"
          : "value" in item
            ? String(item.value)
            : "Eigener Wert")
    );
  }
  return "version" in item ? "Vorgänger · Stand " + String(item.version) : "Entscheid";
}
const captions = new Map(
  Object.entries({
    reference: "Nummer im Plan",
    page: "Seite",
    name: "Name",
    supply: "Zuluft (m³/h)",
    extract: "Abluft (m³/h)",
    point: "Ort",
    source: "Fundstelle",
    label: "Funktion",
    bmk: "Plan-BMK",
    signal: "Signalart",
    communication: "Kommunikation",
    note: "Notiz",
    zoneId: "Regelzone",
    roomId: "Planraum",
    outline: "Raumumriss",
    device: "Feldgerät",
    DO: "DO",
    AO: "AO",
    DI: "DI",
    AI: "AI",
  }),
);
export function describeField(key: string, labels: Record<string, string>) {
  const [kind, id, field] = key.split(":");
  if (kind === "revision") {
    return revisionLabels.get(id ?? "") ?? "Revision";
  }
  const prefix = kind + ":" + id;
  return (labels[prefix] ?? prefix) + (field ? " · " + (captions.get(field) ?? field) : "");
}
function describeEntry(value: unknown) {
  if (typeof value !== "object" || !value) {
    return String(value);
  }
  if ("deviceId" in value && "kind" in value) {
    return (value.kind === "create" ? "Angelegt · " : "Verknüpft · ") + String(value.deviceId);
  }
  if ("name" in value) {
    return String(value.name);
  }
  if ("label" in value) {
    return String(value.label) + ("bmk" in value && value.bmk ? " · " + String(value.bmk) : "");
  }
  if ("x" in value && "y" in value) {
    const label = "symbol" in value ? String(value.symbol) + " · " : "";
    return (
      label +
      "X " +
      Number((Number(value.x) * 100).toFixed(4)) +
      " % / Y " +
      Number((Number(value.y) * 100).toFixed(4)) +
      " %"
    );
  }
  return JSON.stringify(value);
}
export function describeValue(
  key: string,
  encoded: string | undefined,
  labels: Record<string, string>,
) {
  if (encoded === undefined) {
    return "Kein Eintrag";
  }
  const value: unknown = JSON.parse(encoded);
  if (key === "revision:status") {
    return value === "active" || value === "review" || value === "archived"
      ? revisionState[value]
      : "Unbekannt";
  }
  if ((key === "revision:cases" || key === "revision:choices") && Array.isArray(value)) {
    return value.length ? value.map(decisionLabel).join(" / ") : "Keine Einträge";
  }
  if (value === null) {
    return "Offen";
  }
  if (value === "") {
    return "Leer";
  }
  if (key.endsWith(":roomId")) {
    return labels["room:" + String(value)] ?? String(value);
  }
  if (key.endsWith(":zoneId")) {
    return labels["zone:" + String(value)] ?? String(value);
  }
  if (Array.isArray(value)) {
    return value.length ? value.map(describeEntry).join(" · ") : "Kein Umriss";
  }
  return describeEntry(value);
}
