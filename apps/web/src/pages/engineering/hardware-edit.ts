import { hardwarePoints, pointKey } from "@infralink/domain";
import type { HwPoint, HardwareIssue, IoPoint, hardwareBalance } from "@infralink/domain";
import type { Wiring, ChannelInput, ModuleInput } from "../../api/hardware-queries.ts";

export type Balance = ReturnType<typeof hardwareBalance>;
export const issueTitles = {
  MODULE_ID: "Modul doppelt erfasst.",
  SLOT: "Steckplatz fehlt oder ist doppelt.",
  MODULE_NAME: "Modulbezeichnung fehlt.",
  EMPTY: "Mindestens einen Kanal erfassen.",
  CHANNEL_ID: "Kanalidentität ist ungültig.",
  CHANNEL: "Kanalnummer fehlt oder ist doppelt.",
  TERMINAL: "Klemme am Modul doppelt belegt.",
  DUPLICATE: "Punkt mehrfach belegt. Eine Zuordnung lösen.",
  TYPE: "Der Punkttyp stimmt nicht mit dem Kanal überein.",
  RESERVED: "Reservierter Kanal ist belegt.",
  UNKNOWN_POINT: "Punkt entfallen oder Bedarf geändert. Zuordnung lösen und speichern.",
} satisfies Record<HardwareIssue["code"], string>;
function emptyChannel(code: string, kind: HwPoint): ChannelInput {
  return {
    id: crypto.randomUUID(),
    code,
    kind,
    reserve: false,
    terminal: "",
    connection: "",
    target: null,
  };
}
export function withCapacity(module: ModuleInput, kind: HwPoint, count: number) {
  const occupied = new Set(module.channels.map((c) => c.code.trim()));
  const channels = module.channels.slice();
  let number = 1;
  for (let n = 0; n < count; n++) {
    while (occupied.has(String(number))) {
      number++;
    }
    channels.push(emptyChannel(String(number++), kind));
  }
  return { ...module, channels };
}
export function pointText(p: IoPoint, names: ReadonlyMap<string, string>) {
  return (names.get(p.objectId) ?? "Entfallen") + " · " + p.kind + " " + p.ordinal;
}
/** Auch bei grossen Steuerungen werden nur die sichtbaren Einzelpunkte erzeugt. */
export function pointPage(
  data: Wiring,
  assigned: ReadonlySet<string>,
  kind: HwPoint | undefined,
  search: string,
  page: number,
) {
  const term = search.trim().toLocaleLowerCase("de-CH");
  const source = term
    ? data.needs.filter((n) =>
        (n.name + " " + n.description).toLocaleLowerCase("de-CH").includes(term),
      )
    : data.needs;
  const limit = 25;
  const rows = [];
  let skipped = 0;
  for (const p of hardwarePoints(source, assigned, kind)) {
    if (skipped++ < page * limit) {
      continue;
    }
    if (rows.length === limit) {
      return { rows, more: true };
    }
    rows.push({ ...p, key: pointKey(p) });
  }
  return { rows, more: false };
}
