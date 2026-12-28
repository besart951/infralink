import type { Member } from "./access.ts";

/**
 * Echtzeit (ADR 0001 Abschnitt 5, ADR 0004): wer ein Live-Ereignis sehen darf, Sperre pro Feldgerät und die
 * Nachrichten über WebSocket. Frontend und Backend teilen diese Typen (ADR 0002).
 */

export const VISIBILITY_KINDS = [
  "tenant",
  "admins",
  "owner",
  "building-group",
  "cabinet",
  "project",
  "inspection",
  "price-book",
  "cost",
  "offer",
] as const;
export type VisibilityKind = (typeof VISIBILITY_KINDS)[number];

/** Wer ein Ereignis erhält (Pflichtenheft 7.4: Mandant, Projekt, Rolle). */
export type Visibility =
  /** Alle Mitglieder des Mandanten, z. B. Kataloge und IWS-Codes. */
  | { readonly kind: "tenant" }
  /** Nur Mandanten-Admins (Admins des Bauherrn), z. B. Firmen und Mitglieder. */
  | { readonly kind: "admins" }
  /** Nur Bauherr/MTE, einschliesslich Mitgliedern ohne Administration. */
  | { readonly kind: "owner" }
  /** Wer mindestens einen Schaltschrank der Gebäudegruppe sieht. */
  | { readonly kind: "building-group"; readonly id: string }
  /** Wer den Schaltschrank sieht (Bauherr oder Projektzugriff), mit allem darunter. */
  | { readonly kind: "cabinet"; readonly id: string }
  /** Bauherr und Mitglieder des Projekts. */
  | { readonly kind: "project"; readonly id: string }
  | { readonly kind: "price-book"; readonly id: string }
  | {
      readonly kind: "cost" | "offer" | "inspection";
      readonly id: string;
      readonly projectId: string;
    };

/** Was ein verbundenes Konto sieht; wird bei Projekt- und Mitgliedsänderungen neu bestimmt. */
export type Viewer = {
  readonly member: Member;
  readonly cabinetIds: ReadonlySet<string>;
  readonly buildingGroupIds: ReadonlySet<string>;
  readonly projectIds: ReadonlySet<string>;
  readonly inspectionCabinets?: ReadonlyMap<string, ReadonlySet<string>>;
  readonly costProjectIds?: ReadonlySet<string>;
};

/** Live-Ereignisse nur an Berechtigte (FA-707, T-14). Der Bauherr sieht die ganze Struktur (FA-104). */
export function canSeeEvent(viewer: Viewer, visibility: Visibility): boolean {
  const owner = viewer.member.companyType === "owner";
  switch (visibility.kind) {
    case "inspection":
      return (
        !!visibility.projectId &&
        !!visibility.id &&
        (owner || viewer.inspectionCabinets?.get(visibility.projectId)?.has(visibility.id) === true)
      );
    case "price-book":
      return (
        !owner && viewer.member.companyId === visibility.id && Boolean(viewer.costProjectIds?.size)
      );
    case "cost":
    case "offer":
      if (!visibility.projectId || !visibility.id) {
        return false;
      }
      return owner
        ? visibility.kind === "offer"
        : viewer.member.companyId === visibility.id &&
            viewer.costProjectIds?.has(visibility.projectId) === true;
    case "tenant":
      return true;
    case "owner":
      return owner;
    case "admins":
      // Mandanten-Admins sind Admins des Bauherrn (ADR 0003), nicht Admins einer Planer- oder Unternehmerfirma.
      return owner && viewer.member.isAdmin;
    case "building-group":
      return owner || viewer.buildingGroupIds.has(visibility.id);
    case "cabinet":
      return owner || viewer.cabinetIds.has(visibility.id);
    case "project":
      return owner || viewer.projectIds.has(visibility.id);
    default: {
      const unknown: never = visibility;
      return unknown;
    }
  }
}

/** Gespeicherte Form `(visibility, visibility_id)` zurück in den Typ; unbekannt heisst niemand ausser Admins. */
export function visibilityOf(
  kind: string,
  id: string | null,
  projectId: string | null = null,
): Visibility {
  switch (kind) {
    case "price-book":
      return { kind, id: id ?? "" };
    case "cost":
    case "offer":
    case "inspection":
      return { kind, id: id ?? "", projectId: projectId ?? "" };
    case "tenant":
    case "owner":
      return { kind };
    case "building-group":
    case "cabinet":
    case "project":
      return id === null ? { kind: "admins" } : { kind, id };
    default:
      return { kind: "admins" };
  }
}

/** Sperre läuft nach 2 Minuten ohne Heartbeat ab (FA-706). */
export const LOCK_TTL_MS = 2 * 60 * 1000;
/** Heartbeat bei Aktivität höchstens so oft; deutlich unter der Ablaufzeit. */
export const LOCK_HEARTBEAT_MS = 30 * 1000;

export type LockHolder = {
  readonly userId: string;
  readonly name: string;
  readonly expiresAt: string;
};

/** Live-Ereignis, wie es der Client erhält (Outbox-Zeile ohne Mandant und Transaktions-ID). */
export type LiveEvent = {
  readonly seq: number;
  /** Stand in der Outbox («Transaktion:Nummer»); damit holt der Client nach einem Unterbruch nach. */
  readonly cursor: string;
  readonly entity: string;
  readonly entityId: string | null;
  readonly operation: string;
  readonly version: number | null;
  readonly changedFields: ReadonlyArray<string>;
  readonly scope: Readonly<Record<string, string>> | null;
  readonly actorId: string | null;
  readonly visibility: Visibility;
};

/** Wo jemand gerade arbeitet (Pflichtenheft 7.4). */
export type PresenceEntry = {
  readonly userId: string;
  readonly name: string;
  readonly controllerId: string;
  readonly fieldDeviceId: string | null;
};

/** Nachrichten vom Client. */
export type ClientMessage =
  /** Verpasste Ereignisse nach dem Stand `after` nachholen (FA-707). */
  | { readonly type: "resume"; readonly after: string }
  /** Was der Tab gerade zeigt: Grundlage für die Präsenz. */
  | {
      readonly type: "view";
      readonly controllerId: string | null;
      readonly fieldDeviceId: string | null;
    }
  | { readonly type: "lock"; readonly fieldDeviceId: string }
  | { readonly type: "heartbeat"; readonly fieldDeviceId: string }
  | { readonly type: "unlock"; readonly fieldDeviceId: string };

/** Nachrichten vom Server. */
export type ServerMessage =
  /** Verbunden; `cursor` ist der Stand, ab dem der Client mitliest. */
  | { readonly type: "ready"; readonly cursor: string; readonly userId: string }
  | { readonly type: "event"; readonly event: LiveEvent }
  /** Lücke zu gross oder älter als die Outbox (7 Tage): Ansicht neu laden. */
  | { readonly type: "reset"; readonly cursor: string }
  /** Antwort auf «lock»; ohne Erfolg mit der Person, die das Gerät bearbeitet. */
  | {
      readonly type: "lock-result";
      readonly fieldDeviceId: string;
      readonly ok: boolean;
      readonly holder: LockHolder | null;
    }
  | {
      readonly type: "presence";
      readonly controllerId: string;
      readonly entries: ReadonlyArray<PresenceEntry>;
    }
  | { readonly type: "error"; readonly code: string; readonly message: string };
