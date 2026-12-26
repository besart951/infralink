import { countController } from "./counters.ts";
import { HW_POINTS } from "./values.ts";
import type { BacnetObjectType, HwPoint, HwPointCounts } from "./values.ts";

export const planNumber = (index: number) => String(index + 1).padStart(2, "0");

export const PLAN_LIMITS = {
  bytes: 20 * 1024 * 1024,
  pages: 50,
  positions: 3000,
  rooms: 1000,
  zones: 1000,
  outline: 256,
  airflow: 10_000_000,
  io: 9999,
} as const;

export type PlanPoint = { readonly x: number; readonly y: number };
/** Fläche eines geschlossenen Umrisses im sichtbaren Plan. Eine Linie hat keine Fläche. */
export function outlineArea(points: ReadonlyArray<PlanPoint>) {
  let from = points.at(-1);
  let area = 0;
  for (const p of points) {
    if (from) {
      area += from.x * p.y - from.y * p.x;
    }
    from = p;
  }
  return Math.abs(area) / 2;
}
export type PlanEstimate = Readonly<Record<HwPoint, number | null>>;
export const emptyEstimate: PlanEstimate = { DO: null, AO: null, DI: null, AI: null };

export type PlanAirflow = {
  readonly supply: number | null;
  readonly extract: number | null;
};

export type PlanCapacity = number | null | PlanAirflow;
export function centralFlows(capacity: PlanCapacity): PlanAirflow {
  return typeof capacity === "number" || capacity === null
    ? { supply: capacity, extract: capacity }
    : capacity;
}
const precise = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/** FA-803 · Messgrössen in m³/h je Luftrichtung, unabhängig von der Zahl der Regler. */
export function airflowBalance(rooms: ReadonlyArray<PlanAirflow>, capacity: PlanCapacity) {
  const target = centralFlows(capacity);
  function direction(key: keyof PlanAirflow) {
    const total = precise(rooms.reduce((sum, room) => sum + (room[key] ?? 0), 0));
    const missing = rooms.filter((room) => room[key] === null).length;
    const value = target[key];
    const difference =
      value === null || missing > 0 || rooms.length === 0 ? null : precise(total - value);
    return { total, missing, difference };
  }
  return { supply: direction("supply"), extract: direction("extract") };
}

/** Koordinaten in der sichtbaren, gedrehten Seite. Ursprung links oben, Bereich 0 bis 1. */
export type PlanRoom = PlanAirflow & {
  readonly id: string;
  readonly name: string;
  readonly page: number;
  readonly outline: ReadonlyArray<PlanPoint>;
};
export type PlanZone = {
  readonly id: string;
  readonly name: string;
  readonly roomId: string | null;
};
export type PlanPosition = PlanPoint & {
  readonly id: string;
  readonly page: number;
  readonly source: (PlanPoint & { readonly symbol: string }) | null;
  readonly label: string;
  readonly bmk: string;
  readonly signal: string;
  readonly communication: string;
  readonly note: string;
  readonly zoneId: string | null;
  readonly estimate: PlanEstimate;
};
export type Schematic = {
  readonly pages: ReadonlyArray<{ readonly capacity: PlanCapacity; readonly note: string }>;
  readonly rooms: ReadonlyArray<PlanRoom>;
  readonly zones: ReadonlyArray<PlanZone>;
  readonly positions: ReadonlyArray<PlanPosition>;
};

type LinkedHardware = {
  readonly id: string;
  readonly objects: ReadonlyArray<{
    readonly type: BacnetObjectType;
    readonly hwPoints: HwPointCounts;
  }>;
};

/** FA-805 · Offene Schätzungen bleiben sichtbar, echte Geräte zählen pro ID einmal. */
export function planIo(
  positions: ReadonlyArray<Pick<PlanPosition, "estimate">>,
  links: ReadonlyArray<LinkedHardware | null>,
) {
  const devices = new Map(
    links.flatMap((device) => (device ? [[device.id, device] as const] : [])),
  );
  const objects = [...devices.values()].flatMap((d) => d.objects);
  const estimated: Record<HwPoint, number | null> = { ...emptyEstimate };
  const missing = { DO: 0, AO: 0, DI: 0, AI: 0 };
  for (const { estimate } of positions) {
    for (const kind of HW_POINTS) {
      const n = estimate[kind];
      if (n === null) {
        missing[kind]++;
      } else {
        estimated[kind] = (estimated[kind] ?? 0) + n;
      }
    }
  }
  return {
    devices: devices.size,
    objects: objects.length,
    confirmed: countController(objects).hw,
    estimated,
    missing,
  };
}

type PlanQuestion = {
  readonly page: number | null;
  readonly message: string;
  readonly positionId?: string;
  readonly zoneId?: string;
};

/** FA-803, FA-807 · Abklärungen zum gleichen Stand für Ansicht und Planungsausgabe. */
export function planQuestions(drawing: Schematic): ReadonlyArray<PlanQuestion> {
  const result: Array<PlanQuestion> = [];
  for (const [index, header] of drawing.pages.entries()) {
    const page = index + 1;
    const rooms = drawing.rooms.filter((r) => r.page === page);
    if (header.note.trim()) {
      result.push({ page, message: header.note });
    }
    if (!rooms.length) {
      continue;
    }
    const balance = airflowBalance(rooms, header.capacity);
    const target = centralFlows(header.capacity);
    for (const [name, flow, central] of [
      ["Zuluft", balance.supply, target.supply],
      ["Abluft", balance.extract, target.extract],
    ] as const) {
      if (flow.difference === null) {
        result.push({
          page,
          message:
            name +
            " offen · " +
            (flow.missing ? flow.missing + " Raumangabe(n) fehlen" : "Zentralwert fehlt"),
        });
      } else if (flow.difference !== 0) {
        result.push({
          page,
          message:
            name +
            " · " +
            flow.total +
            " m³/h in den Räumen, " +
            central +
            " m³/h an der Zentrale. Differenz " +
            (flow.difference > 0 ? "+" : "") +
            flow.difference +
            " m³/h prüfen.",
        });
      }
    }
  }
  for (const [i, z] of drawing.zones.entries()) {
    const members = drawing.positions.filter((p) => p.zoneId === z.id);
    if (!members.some((p) => /Raumfühler|Raumtemperatur|CO₂|CO2/i.test(p.label))) {
      const room = drawing.rooms.find((r) => r.id === z.roomId);
      result.push({
        page: room?.page ?? members[0]?.page ?? null,
        zoneId: z.id,
        message: "Regelzone " + planNumber(i) + " · Raumfühler und Regelgrösse prüfen",
      });
    }
  }
  for (const p of drawing.positions) {
    const issue = (message: string) => {
      result.push({ page: p.page, positionId: p.id, message });
    };
    if (p.note.trim()) {
      issue(p.note);
    }
    if (!p.communication.trim() || !p.signal.trim()) {
      issue(
        [!p.signal.trim() ? "Signalart" : "", !p.communication.trim() ? "Kommunikation" : ""]
          .filter(Boolean)
          .join(" und ") + " offen",
      );
    }
  }
  return result;
}
