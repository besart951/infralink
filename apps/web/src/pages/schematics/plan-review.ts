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
