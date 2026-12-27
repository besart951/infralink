import { HW_POINTS, hardwareBalance, hardwarePoints } from "@infralink/domain";
import type { CHANNEL_STATES } from "@infralink/domain";
import type { Wiring } from "../../api/hardware-queries.ts";
import type { ExportSheet } from "../../exports/tabular.ts";
export const stateLabel = {
  used: "Belegt",
  free: "Frei",
  reserved: "Reserve",
  invalid: "Ungültig",
} satisfies Record<(typeof CHANNEL_STATES)[number], string>;
export const balanceColumns = [
  "Typ",
  "Bedarf",
  "Kapazität",
  "Belegt",
  "Frei",
  "Reserve",
  "Ungültig",
  "Fehlend",
];
export function balanceRows(balance: ReturnType<typeof hardwareBalance>) {
  return HW_POINTS.map((kind) => {
    const b = balance.byType[kind];
    return [
      kind,
      b.required,
      b.capacity,
      b.used,
      b.free,
      b.reserved,
      b.invalid,
      b.missing,
    ] as const;
  });
}
export function wiringSheets(
  plan: Pick<Wiring, "version" | "modules" | "needs" | "previousNames" | "expiredPoints">,
): Array<ExportSheet> {
  const { version, needs, modules, previousNames } = plan;
  const balance = hardwareBalance(needs, modules, plan.expiredPoints);
  const sources = new Map(needs.map((n) => [n.id, n]));
  const summary: ExportSheet = {
    name: "Bilanz",
    columns: ["Stand", ...balanceColumns],
    rows: balanceRows(balance).map((row) => [version, ...row]),
  };
  const channels: ExportSheet = {
    name: "Kanäle",
    columns: [
      "Steckplatz",
      "Modul",
      "Kanal",
      "Typ",
      "Klemme",
      "Anschluss",
      "Status",
      "Object Name",
      "Punkttyp",
      "Nr.",
    ],
    rows: modules.flatMap((m, i) =>
      m.channels.map((c, j) => {
        const p = c.target;
        return [
          m.slot,
          m.label,
          c.code,
          c.kind,
          c.terminal || "offen",
          c.connection || "offen",
          stateLabel[balance.states[i]?.[j] ?? "invalid"],
          p ? (sources.get(p.objectId)?.name ?? previousNames[p.objectId] ?? "Entfallen") : null,
          p?.kind ?? null,
          p?.ordinal ?? null,
        ];
      }),
    ),
  };
  const open: ExportSheet = {
    name: "Offene Punkte",
    columns: ["Object Name", "Beschreibung", "Typ", "Nr."],
    rows: [],
  };
  for (const point of hardwarePoints(needs, balance.assigned)) {
    const source = sources.get(point.objectId);
    if (source) {
      open.rows.push([source.name, source.description, point.kind, point.ordinal]);
    }
  }
  return [summary, channels, open];
}
