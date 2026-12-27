/** FA-815 · Zusatzbeschriftungen arbeiten ausschliesslich mit bestätigten Gerätewerten. */
export const LABEL_FIELDS = [
  "name",
  "systemPart",
  "apparatus",
  "position",
  "plantCode",
  "roomNumber",
  "textIndividual",
  "bmk",
  "literal",
] as const;
export const LABEL_SCOPES = ["controller", "project", "tenant"] as const;
export type LabelField = (typeof LABEL_FIELDS)[number];
export type LabelPart = {
  readonly field: LabelField;
  readonly before: string;
  readonly literal: string;
  readonly digits: number;
  readonly required: boolean;
};
type LabelDevice = {
  readonly name: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: number;
  readonly plantCode: number;
  readonly roomNumber: string | null;
  readonly textIndividual: string | null;
  readonly bmk: string | null;
};
export function renderDeviceLabel(device: LabelDevice, parts: ReadonlyArray<LabelPart>) {
  const missing: Array<LabelField> = [];
  let text = "";
  for (const part of parts) {
    const value = part.field === "literal" ? part.literal : device[part.field];
    if (value === null || String(value).trim() === "") {
      if (part.required) {
        missing.push(part.field);
      }
      continue;
    }
    if (text !== "") {
      text += part.before;
    }
    text += typeof value === "number" ? String(value).padStart(part.digits, "0") : value;
  }
  return { text, missing };
}

export type LabelProfile = {
  readonly name: string;
  readonly purpose: string;
  readonly scope: (typeof LABEL_SCOPES)[number];
  readonly source: { readonly title: string; readonly revision: string; readonly location: string };
  readonly parts: ReadonlyArray<LabelPart>;
};

export function allowsLabelDigits(field: LabelField) {
  return field === "position" || field === "plantCode";
}
type LabelErrors = Partial<
  Record<"title" | "revision" | "location" | "name" | "purpose" | "parts", string>
>;
export function labelIssues(profile: LabelProfile): LabelErrors {
  const issues: LabelErrors = {};
  if (!profile.name.trim()) {
    issues.name = "Bitte den Profilnamen eingeben.";
  }
  if (!profile.purpose.trim()) {
    issues.purpose = "Bitte den Einsatzzweck angeben.";
  }
  if (!profile.source.title.trim()) {
    issues.title = "Bitte die verbindliche Liste oder Richtlinie nennen.";
  }
  if (!profile.source.revision.trim()) {
    issues.revision = "Bitte den Ausgabestand angeben.";
  }
  if (!profile.source.location.trim()) {
    issues.location = "Bitte Seite oder Fundstelle ergänzen.";
  }
  const index = profile.parts.findIndex(
    (p) =>
      (p.field === "literal" ? !p.literal.trim() : p.literal !== "") ||
      (p.digits !== 0 && !allowsLabelDigits(p.field)),
  );
  if (index >= 0) {
    issues.parts = "Bitte festen Text und Stellenzahl in Teil " + (index + 1) + " prüfen.";
  } else if (!profile.parts.some((part) => part.field !== "literal")) {
    issues.parts = "Bitte mindestens einen Gerätewert einfügen.";
  }
  return issues;
}

/** Der Client darf die Geltung nicht auf einen fremden Projektstand übertragen. */
export function labelTarget(
  scope: LabelProfile["scope"],
  controllerId: string,
  requested: string | null,
  active: string | null,
) {
  switch (scope) {
    case "controller":
      return requested === null ? { controllerId, projectId: null } : undefined;
    case "tenant":
      return requested === null ? { controllerId: null, projectId: null } : undefined;
    case "project":
      return requested !== null && requested === active
        ? { controllerId: null, projectId: requested }
        : undefined;
    default:
      return scope satisfies never;
  }
}
