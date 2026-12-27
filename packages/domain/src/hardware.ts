import { HW_POINTS } from "./values.ts";
import type { HwPoint } from "./values.ts";
export type IoNeed = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly counts: Readonly<Record<HwPoint, number>>;
};
export type IoPoint = {
  readonly objectId: string;
  readonly kind: HwPoint;
  readonly ordinal: number;
};
export type IoChannel = {
  readonly id: string;
  readonly code: string;
  readonly kind: HwPoint;
  readonly terminal: string;
  readonly connection: string;
  readonly reserve: boolean;
  readonly target: IoPoint | null;
};
export type IoModule = {
  readonly id: string;
  readonly slot: string;
  readonly label: string;
  readonly channels: ReadonlyArray<IoChannel>;
};

export function pointKey(point: IoPoint) {
  return [point.objectId, point.kind, point.ordinal].join("/");
}
/** PR-20 · AP–AS enthält Anzahlen. Auch bei grossen Mengen werden nur sichtbare Seiten aufgebaut. */
export function* hardwarePoints(
  needs: ReadonlyArray<IoNeed>,
  assigned?: ReadonlySet<string>,
  filter?: HwPoint,
) {
  for (const need of needs) {
    for (const kind of HW_POINTS) {
      if (filter && filter !== kind) {
        continue;
      }
      for (let ordinal = 1; ordinal <= need.counts[kind]; ordinal++) {
        const point = { objectId: need.id, kind, ordinal };
        if (!assigned?.has(pointKey(point))) {
          yield point;
        }
      }
    }
  }
}
function totals() {
  return { required: 0, used: 0, missing: 0, free: 0, capacity: 0, reserved: 0, invalid: 0 };
}

export const HARDWARE_ERRORS = [
  "MODULE_ID",
  "SLOT",
  "MODULE_NAME",
  "EMPTY",
  "CHANNEL_ID",
  "CHANNEL",
  "TERMINAL",
  "DUPLICATE",
  "TYPE",
  "RESERVED",
  "UNKNOWN_POINT",
] as const;
export type HardwareIssue = {
  readonly code: (typeof HARDWARE_ERRORS)[number];
  readonly moduleIndex: number;
  readonly channelIndex: number | null;
};
export const CHANNEL_STATES = ["free", "used", "reserved", "invalid"] as const;
type ChannelState = (typeof CHANNEL_STATES)[number];

function duplicates(values: ReadonlyArray<string>) {
  const seen = new Set<string>(),
    repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      repeated.add(value);
    }
    seen.add(value);
  }
  return repeated;
}
function normalized(value: string) {
  return value.trim().toUpperCase();
}

export function hardwareBalance(
  needs: ReadonlyArray<IoNeed>,
  modules: ReadonlyArray<IoModule>,
  expiredPoints: ReadonlyArray<string> = [],
) {
  const expired = new Set(expiredPoints);
  const byType = { DO: totals(), AO: totals(), DI: totals(), AI: totals() };
  const lookup = new Map(needs.map((n) => [n.id, n]));
  const assigned = new Set<string>();
  const errors: Array<HardwareIssue> = [];
  const repeated = duplicates(
    modules.flatMap((m) => m.channels.flatMap((c) => (c.target ? [pointKey(c.target)] : []))),
  );
  const slots = duplicates(modules.map((m) => normalized(m.slot)));
  const ids = duplicates(modules.map((m) => m.id));
  for (const need of needs) {
    for (const kind of HW_POINTS) {
      byType[kind].required += need.counts[kind];
    }
  }
  const states = modules.map((unit, moduleIndex) => {
    const problem = (code: HardwareIssue["code"], channelIndex: number | null = null) =>
      errors.push({ code, moduleIndex, channelIndex });
    const start = errors.length;
    if (!unit.id || ids.has(unit.id)) {
      problem("MODULE_ID");
    }
    if (!unit.label.trim()) {
      problem("MODULE_NAME");
    }
    if (!unit.slot.trim() || slots.has(normalized(unit.slot))) {
      problem("SLOT");
    }
    if (!unit.channels.length) {
      problem("EMPTY");
    }
    const invalidModule = errors.length !== start;
    const channelIds = duplicates(unit.channels.map((c) => c.id));
    const codes = duplicates(unit.channels.map((c) => normalized(c.code)));
    const terminals = duplicates(unit.channels.map((c) => normalized(c.terminal)).filter(Boolean));
    return unit.channels.map((c, index): ChannelState => {
      const before = errors.length;
      if (!c.id || channelIds.has(c.id)) {
        problem("CHANNEL_ID", index);
      }
      if (!c.code.trim() || codes.has(normalized(c.code))) {
        problem("CHANNEL", index);
      }
      if (terminals.has(normalized(c.terminal))) {
        problem("TERMINAL", index);
      }
      if (c.target) {
        if (c.reserve) {
          problem("RESERVED", index);
        }
        if (c.kind !== c.target.kind) {
          problem("TYPE", index);
        }
        const count = lookup.get(c.target.objectId)?.counts[c.target.kind] ?? 0;
        if (
          expired.has(pointKey(c.target)) ||
          !Number.isInteger(c.target.ordinal) ||
          c.target.ordinal < 1 ||
          c.target.ordinal > count
        ) {
          problem("UNKNOWN_POINT", index);
        }
        if (repeated.has(pointKey(c.target))) {
          problem("DUPLICATE", index);
        }
      }
      const state =
        invalidModule || errors.length !== before
          ? "invalid"
          : c.target
            ? "used"
            : c.reserve
              ? "reserved"
              : "free";
      byType[c.kind].capacity++;
      byType[c.kind][state]++;
      if (state === "used" && c.target) {
        assigned.add(pointKey(c.target));
      }
      return state;
    });
  });
  for (const kind of HW_POINTS) {
    byType[kind].missing = byType[kind].required - byType[kind].used;
  }
  return { byType, errors, states, assigned };
}

/** FA-816 · Massgebend ist die kleinste zwischenzeitlich verfügbare Anzahl. */
export function expiredAssignments(
  modules: ReadonlyArray<IoModule>,
  changes: ReadonlyArray<{ id: string } & Record<HwPoint, number | null>>,
) {
  const lowest = new Map(changes.map((row) => [row.id, row]));
  const expired: Array<string> = [];
  for (const unit of modules) {
    for (const { target } of unit.channels) {
      if (!target) {
        continue;
      }
      const n = lowest.get(target.objectId)?.[target.kind];
      if (n !== null && n !== undefined && target.ordinal > n) {
        expired.push(pointKey(target));
      }
    }
  }
  return expired.sort();
}
