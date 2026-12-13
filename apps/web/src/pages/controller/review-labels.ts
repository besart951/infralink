import type { ControllerAction, ControllerStatus, Severity } from "@infralink/domain";
import { CONTROLLER_STATUSES, isOneOf } from "@infralink/domain";

/** PR-18: Die API liefert jede Projektvariante einmal, unabhängig von der Gerätezahl. */
export function openDeviationSummary(state: {
  readonly deviations: ReadonlyArray<{ readonly confirmed: boolean }>;
  readonly projectTemplates: ReadonlyArray<{ readonly status: "open" | "confirmed" }>;
}) {
  const objects = state.deviations.filter((entry) => !entry.confirmed).length;
  const variants = state.projectTemplates.filter((entry) => entry.status === "open").length;
  return {
    total: objects + variants,
    details: `Objektabweichungen: ${objects} · Varianten: ${variants}`,
  };
}

/** Statusnamen wie im Pflichtenheft 2.4. */
export function statusLabel(status: ControllerStatus): string {
  switch (status) {
    case "draft":
      return "Entwurf";
    case "review-phase-3":
      return "In Prüfung Phase 3";
    case "released-phase-3":
      return "Freigegeben Phase 3";
    case "execution-phase-5":
      return "Ausführung Phase 5";
    case "review-phase-5":
      return "In Prüfung Phase 5";
    case "accepted":
      return "Abgenommen";
    default:
      return status satisfies never;
  }
}

/** Freigegebene und abgenommene Stände sind gesperrt (Pflichtenheft 2.4). */
export function statusTone(status: ControllerStatus): "ok" | "accent" | undefined {
  switch (status) {
    case "released-phase-3":
    case "accepted":
      return "ok";
    case "review-phase-3":
    case "review-phase-5":
      return "accent";
    case "draft":
    case "execution-phase-5":
      return undefined;
    default:
      return status satisfies never;
  }
}

type ActionKind = "submit" | "record" | "reject" | "plain";

/** Knopftext und Art des Dialogs einer Aktion. */
export type ActionInfo = { readonly label: string; readonly kind: ActionKind };

/** Knopftext wie im Pflichtenheft 2.4 und Art des Dialogs. */
export function actionInfo(action: ControllerAction): ActionInfo {
  switch (action) {
    case "submit-phase-3":
      return { label: "Zur Prüfung einreichen", kind: "submit" };
    case "release-phase-3":
      return { label: "Freigeben", kind: "record" };
    case "reject-phase-3":
      return { label: "Zurückweisen", kind: "reject" };
    case "start-execution":
      return { label: "Ausführung starten", kind: "plain" };
    case "submit-phase-5":
      return { label: "Zur Abnahme einreichen", kind: "submit" };
    case "accept":
      return { label: "Abnehmen", kind: "record" };
    case "reject-phase-5":
      return { label: "Zurückweisen", kind: "reject" };
    case "reopen-to-draft":
      return { label: "Revision öffnen: Entwurf", kind: "plain" };
    case "reopen-to-execution":
      return { label: "Revision öffnen: Ausführung", kind: "plain" };
    default:
      return action satisfies never;
  }
}

/** Welche Befunde das Einreichen verhindern (FA-702); Spiegel von `blockingFindings` für die Vorschau. */
export function checkOf(action: ControllerAction): "submit-phase-3" | "submit-phase-5" | undefined {
  return action === "submit-phase-3" || action === "submit-phase-5" ? action : undefined;
}

const FIELD_LABELS = new Map<string, string>([
  ["objectName", "Object Name"],
  ["description", "Description"],
  ["textFix", "Text fix"],
  ["textIndividual", "Text individuell"],
  ["stateText", "Zustandstext"],
  ["notificationClass", "Meldeklasse"],
  ["alarmDefinition", "Alarm/Definition"],
  ["refObject", "Referenzobjekt"],
  ["hwPoints", "HW-Punkte"],
  ["gmsVisible", "GMS sichtbar"],
  ["bmk", "BMK"],
  ["unit", "Einheit"],
  ["remark", "Bemerkung"],
  ["instanceNumber", "Instanznummer"],
  ["size", "Grösse"],
  ["responsibility", "Zuständigkeit"],
  ["custom", "Eigenes Objekt"],
  ["status", "Status"],
  ["position", "Position"],
  ["template", "Vorlage"],
  ["templateVersion", "Vorlagenversion"],
  ["removedObjectNames", "Entfernte Objekte"],
  ["deletedObjectNames", "Gelöschte Objekte"],
  ["objects", "Objekte"],
  ["added", "Objekte hinzugefügt"],
  ["removed", "Objekte entfernt"],
  ["name", "Name"],
  ["text", "Text"],
  ["target", "Bezug"],
  ["confirmed", "Bestätigt"],
]);

/** Technische Schlüssel, die in der Historie niemandem helfen. */
const HIDDEN_KEYS = new Set(["controllerId", "fieldDeviceId", "scope"]);

type AuditValue =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<string>
  | Readonly<Record<string, string>>;
type AuditValues = Readonly<Record<string, AuditValue>> | null;

function auditText(key: string, value: AuditValue | undefined): string {
  if (key === "status" && typeof value === "string" && isOneOf(CONTROLLER_STATUSES, value)) {
    return statusLabel(value);
  }
  if (key === "confirmed" && Array.isArray(value)) {
    return String(value.length);
  }
  return valueText(value);
}

/**
 * Änderungen eines Audit-Eintrags in Worten (FA-704): nur Felder, die sich geändert haben, ohne technische
 * Schlüssel; beim Anlegen nur der neue, beim Löschen nur der alte Wert.
 */
export function historyChanges(oldValues: AuditValues, newValues: AuditValues): string {
  const keys = [...new Set([...Object.keys(oldValues ?? {}), ...Object.keys(newValues ?? {})])];
  return keys
    .filter((key) => !HIDDEN_KEYS.has(key))
    .flatMap((key) => {
      const before = auditText(key, oldValues?.[key]);
      const after = auditText(key, newValues?.[key]);
      if (oldValues === null) {
        return [`${fieldLabel(key)}: ${after}`];
      }
      if (newValues === null) {
        return [`${fieldLabel(key)}: ${before}`];
      }
      if (before === after) {
        return [];
      }
      // Nur im neuen Stand vorhandene Angaben (z. B. Anzahl Objekte) sind Zusatzinfo, kein Alt-Wert.
      if (!(key in oldValues)) {
        return after === "0" ? [] : [`${fieldLabel(key)}: ${after}`];
      }
      return [`${fieldLabel(key)}: ${before} → ${after}`];
    })
    .join("; ");
}

/** Lesbarer Feldname; unbekannte Felder bleiben, wie sie sind. */
export function fieldLabel(field: string): string {
  return FIELD_LABELS.get(field) ?? field;
}

/** Wert eines Vergleichs oder Audit-Eintrags lesbar machen. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "–";
  }
  if (typeof value === "boolean") {
    return value ? "ja" : "nein";
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(valueText).join(", ");
  }
  if (typeof value === "object") {
    return (
      Object.entries(value)
        .filter(([, count]) => count !== 0)
        .map(([key, count]) => `${key} ${valueText(count)}`)
        .join(", ") || "–"
    );
  }
  return "–";
}

const ENTITY_LABELS = new Map([
  ["sps_controller", "Controller"],
  ["field_device", "Feldgerät"],
  ["bacnet_object", "Objekt"],
  ["controller_revision", "Revision"],
  ["comment", "Kommentar"],
  ["deviation_confirmation", "Abweichungen bestätigt"],
]);
const OPERATION_LABELS = new Map([
  ["create", "angelegt"],
  ["update", "geändert"],
  ["delete", "gelöscht"],
  ["bulk-update", ""],
]);

/** Art und Vorgang eines Audit-Eintrags in Worten (FA-704). */
export function historyLabel(entity: string, operation: string): string {
  const what = ENTITY_LABELS.get(entity) ?? entity;
  const how = OPERATION_LABELS.get(operation) ?? operation;
  return how === "" ? what : `${what} ${how}`;
}

/** Wirkung eines Befunds (Kapitel 5). */
export function severityLabel(severity: Severity): string {
  switch (severity) {
    case "blocks-save":
      return "blockiert Speichern";
    case "blocks-submit":
      return "blockiert Einreichen";
    case "blocks-submit-phase-3":
      return "blockiert Phase 3";
    case "blocks-submit-phase-5":
      return "blockiert Abnahme";
    case "warning":
      return "Warnung";
    case "hint":
      return "Hinweis";
    default:
      return severity satisfies never;
  }
}

const DATE_TIME = new Intl.DateTimeFormat("de-CH", { dateStyle: "short", timeStyle: "short" });

/** Zeitpunkt in Schweizer Schreibweise. */
export function dateTimeText(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}
