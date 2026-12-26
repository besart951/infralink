import { planIo } from "./schematic.ts";
import type { PlanPosition } from "./schematic.ts";

export const REVISION_STATES = ["active", "review", "archived"] as const;
export const SITE_PAGE_SIZE = 50;
type Hardware = NonNullable<Parameters<typeof planIo>[1][number]> & { readonly name: string };
type Entry = Pick<PlanPosition, "page" | "bmk" | "signal" | "communication" | "label"> & {
  readonly positionId: string;
  readonly ordinal: number;
  readonly device: Hardware | null;
};
type Sheet = {
  readonly planId: string;
  readonly title: string;
  readonly number: string;
  readonly index: string;
  readonly status: (typeof REVISION_STATES)[number];
  readonly positions: ReadonlyArray<Entry>;
};

const attributes = [
  ["bmk", "Plan-BMK"],
  ["label", "Funktion"],
  ["signal", "Signalart"],
  ["communication", "Kommunikation"],
] as const;
const clean = (value: string) => value.trim().toUpperCase();
function index(by: Map<string, Set<string>>, key: string, value: string) {
  if (!value) {
    return;
  }
  const values = by.get(key) ?? new Set<string>();
  values.add(value);
  by.set(key, values);
}

/** FA-814 · Eine Geräte-ID kann viele Fundstellen haben. Angaben im Plan sind Hinweise. */
export function projectPlanSummary(plans: ReadonlyArray<Sheet>) {
  const active = plans.filter((p) => p.status === "active");
  const sites = active.flatMap(({ planId, title, index, number, positions }) =>
    positions.map((p) => ({ planId, title, index, number, p })),
  );
  const names = new Map<string, Set<string>>(),
    values = new Map<string, Set<string>>();
  for (const { p } of sites) {
    const id = p.device?.id;
    if (!id) {
      continue;
    }
    if (clean(p.bmk)) {
      index(names, clean(p.bmk), id);
    }
    for (const [key] of attributes) {
      index(values, key + ":" + id, clean(p[key]));
    }
  }
  const occurrences = sites.flatMap(({ p, ...sheet }) => {
    if (!p.device) {
      return [];
    }
    const { id: deviceId, name: deviceName } = p.device;
    const conflicts: Array<string> = [];
    for (const [key, caption] of attributes) {
      if (clean(p[key]) && (values.get(key + ":" + deviceId)?.size ?? 0) > 1) {
        conflicts.push(caption);
      }
    }
    if ((names.get(clean(p.bmk))?.size ?? 0) > 1) {
      conflicts.push("Gleiche Plan-BMK bei mehreren Geräten");
    }
    return [
      {
        ...sheet,
        deviceId,
        deviceName,
        conflicts,
        ordinal: p.ordinal,
        positionId: p.positionId,
        page: p.page,
        bmk: p.bmk,
        label: p.label,
        signal: p.signal,
        communication: p.communication,
      },
    ];
  });
  const { confirmed, devices, objects } = planIo(
    [],
    sites.map((s) => s.p.device),
  );
  return {
    plans: active.length,
    positions: sites.length,
    devices,
    objects,
    confirmed,
    unconfirmed: sites.length - occurrences.length,
    occurrences,
  };
}

import type { RevisionDecision } from "./schematic-revision.ts";
import { HW_POINTS } from "./values.ts";
import type { HwPointCounts } from "./values.ts";
type PairSource = {
  id: string;
  drawing: { positions: ReadonlyArray<{ id: string }> };
  previous?: {
    id: string;
    pairs: ReadonlyArray<{
      previousId: string;
      action: "match" | "defer" | "remove";
      targetId?: string;
    }>;
  };
};
/** Bestätigte Zuordnungen sind unabhängig von der Richtung des Vergleichs. */
export function approvedPairs(left: PairSource, right: PairSource) {
  const forward = right.previous?.id === left.id;
  const history = forward
    ? right.previous
    : left.previous?.id === right.id
      ? left.previous
      : undefined;
  if (!history) {
    return undefined;
  }
  const pairs = new Map<string, RevisionDecision>();
  const leftIds = new Set(left.drawing.positions.map((p) => p.id)),
    rightIds = new Set(right.drawing.positions.map((p) => p.id));
  for (const pair of history.pairs) {
    if (pair.action !== "match") {
      if (forward && leftIds.has(pair.previousId)) {
        pairs.set(pair.previousId, { previousId: pair.previousId, action: pair.action });
      }
      continue;
    }
    const previousId = forward ? pair.previousId : pair.targetId,
      targetId = forward ? pair.targetId : pair.previousId;
    if (previousId && targetId && leftIds.has(previousId) && rightIds.has(targetId)) {
      pairs.set(previousId, {
        previousId,
        targetId,
        action: "match",
        link: false,
        corrections: false,
      });
    }
  }
  return pairs;
}
type SavedDevice = {
  name: string;
  version: number;
  bmk: string | null;
  roomNumber: string | null;
  templateVersion: number;
  templatePattern: string;
  plantName: string;
  controllerDescription: string;
  objects: ReadonlyArray<{
    id: string;
    objectName: string;
    description: string;
    type: string;
    address: number;
    unit: string | null;
    bmk: string | null;
    origin: string;
    hwPoints: HwPointCounts;
  }>;
};
export function snapshotDifference(archive: SavedDevice, now: SavedDevice) {
  const changes: Array<string> = [];
  const labels = [
    ["name", "Gerätename"],
    ["version", "Gerätestand"],
    ["bmk", "Geräte-BMK"],
    ["roomNumber", "Raum"],
    ["plantName", "Anlage"],
    ["controllerDescription", "SPS"],
    ["templatePattern", "Vorlage"],
    ["templateVersion", "Vorlagenversion"],
  ] as const;
  for (const [key, label] of labels) {
    if (archive[key] !== now[key]) {
      changes.push(label);
    }
  }
  const objects = new Map(now.objects.map((o) => [o.id, o]));
  for (const a of archive.objects) {
    const b = objects.get(a.id);
    if (!b) {
      changes.push(a.objectName + " · entfällt");
      continue;
    }
    objects.delete(a.id);
    for (const [key, label] of [
      ["objectName", "Objektname"],
      ["description", "Beschreibung"],
      ["type", "Typ"],
      ["address", "Adresse"],
      ["unit", "Einheit"],
      ["bmk", "Objekt-BMK"],
      ["origin", "Herkunft"],
    ] as const) {
      if (a[key] !== b[key]) {
        changes.push(a.objectName + " · " + label);
      }
    }
    if (HW_POINTS.some((k) => a.hwPoints[k] !== b.hwPoints[k])) {
      changes.push(a.objectName + " · Hardware");
    }
  }
  for (const o of objects.values()) {
    changes.push(o.objectName + " · neu");
  }
  return changes;
}
