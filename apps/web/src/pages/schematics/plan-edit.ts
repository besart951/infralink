import type { PlanPoint, PlanPosition, PlanRoom, PlanZone, Schematic } from "@infralink/domain";
import {
  planNumber as refNumber,
  centralFlows,
  emptyEstimate,
  PLAN_LIMITS,
  HW_POINTS,
} from "@infralink/domain";
import type { PlanData } from "../../api/plan-queries.ts";

export type Selection =
  | { readonly kind: "overview" }
  | { readonly kind: "position" | "room" | "zone"; readonly id: string };
export type PlanLink = PlanData["links"][number];
export type PlanAction = {
  readonly select: (next: Selection) => void;
  readonly change: (drawing: Schematic) => void;
  readonly editable: boolean;
  readonly fieldState: (field: string) => FieldState;
};

export function replaceItem<T extends { readonly id: string }>(items: ReadonlyArray<T>, value: T) {
  return items.map((p) => (p.id === value.id ? value : p));
}
export function newPosition(page: number, point: PlanPoint): PlanPosition {
  return {
    ...point,
    id: crypto.randomUUID(),
    page,
    label: "Neue Position",
    source: null,
    bmk: "",
    signal: "",
    communication: "",
    note: "",
    zoneId: null,
    estimate: emptyEstimate,
  };
}
export function newRoom(page: number, outline: ReadonlyArray<PlanPoint>): PlanRoom {
  return {
    id: crypto.randomUUID(),
    page,
    name: "Neuer Planraum",
    outline,
    supply: null,
    extract: null,
  };
}
export function newZone(room?: PlanRoom): PlanZone {
  return {
    id: crypto.randomUUID(),
    name: room?.name ?? "Neue Regelzone",
    roomId: room?.id ?? null,
  };
}
export function itemCount(n: number, singular: string, plural = singular + "e") {
  return formats.format(n) + " " + (n === 1 ? singular : plural);
}
export function validAmount(value: number | null, integer: boolean) {
  const max = integer ? PLAN_LIMITS.io : PLAN_LIMITS.airflow;
  return (
    value === null ||
    (Number.isFinite(value) && value >= 0 && value <= max && (!integer || Number.isInteger(value)))
  );
}
export function planValidation(drawing: Schematic) {
  if (
    drawing.rooms.length > PLAN_LIMITS.rooms ||
    drawing.zones.length > PLAN_LIMITS.zones ||
    drawing.positions.length > PLAN_LIMITS.positions
  ) {
    return (
      "Maximal " +
      PLAN_LIMITS.positions +
      " Positionen, " +
      PLAN_LIMITS.rooms +
      " Planräume und " +
      PLAN_LIMITS.zones +
      " Regelzonen pro Plan."
    );
  }
  if (
    drawing.pages.some((p) =>
      Object.values(centralFlows(p.capacity)).some((v) => !validAmount(v, false)),
    ) ||
    drawing.rooms.some((r) => !validAmount(r.supply, false) || !validAmount(r.extract, false))
  ) {
    return (
      "Bitte Luftmengen von 0 bis " +
      formats.format(PLAN_LIMITS.airflow) +
      " m³/h eingeben oder offen lassen."
    );
  }
  for (const [index, position] of drawing.positions.entries()) {
    const invalid = HW_POINTS.find((k) => !validAmount(position.estimate[k], true));
    if (invalid) {
      return (
        "Position " +
        refNumber(index) +
        " · Für " +
        invalid +
        " eine ganze Zahl von 0 bis " +
        PLAN_LIMITS.io +
        " eingeben oder offen lassen."
      );
    }
  }
  if (drawing.rooms.some((r) => !r.name.trim())) {
    return "Bitte für jeden Planraum einen Namen angeben.";
  }
  if (drawing.zones.some((z) => !z.name.trim())) {
    return "Bitte jede Regelzone benennen.";
  }
  if (drawing.positions.some((p) => !p.label.trim())) {
    return "Bitte für jede Position eine Funktion angeben.";
  }
  return null;
}
export { refNumber };
const formats = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 3 });
export function flowLabel(amount: number | null) {
  return amount === null ? "offen" : formats.format(amount);
}
export function zoneIndex(drawing: Schematic, id: string | null) {
  return id === null ? -1 : drawing.zones.findIndex((z) => z.id === id);
}
export function roomZone(drawing: Schematic, id: string) {
  return drawing.zones.findIndex((z) => z.roomId === id);
}

export function focusRegion(id: "plan-board" | "plan-detail") {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

export type FieldState = "changed" | "conflict" | undefined;
export function positionStatus(device: PlanLink["device"] | undefined) {
  return device ? "Verknüpft" : device === null ? "Nicht verfügbar" : "Vorschlag";
}
