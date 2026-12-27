import { bindFunctionTarget, functionSections, sameFunctionTarget } from "./functions.ts";
import type { FunctionBlock, FunctionItem, FunctionDevice } from "./functions.ts";
import { hardwareBalance, pointKey } from "./hardware.ts";
import type { IoNeed, IoModule, IoChannel } from "./hardware.ts";
import { alarmFields } from "./ede.ts";
import { HW_POINTS } from "./values.ts";
import type { BacnetObjectType } from "./values.ts";

type Cell = number | string | null;
export type HandoverSheet = {
  name: string;
  columns: Array<string>;
  rows: Array<{ id: string; label: string; values: Array<Cell> }>;
};
export function handoverRow(id: string, label: string, values: ReadonlyArray<Cell | undefined>) {
  return {
    id,
    label,
    values: values.map((v) => (v === undefined || (typeof v === "string" && !v.trim()) ? null : v)),
  };
}

type Row = HandoverSheet["rows"][number];
function interval(row: Row) {
  const match = /^((?:I\/O\/)?[^/]+\/(?:DO|AO|DI|AI)\/)(\d+)(?:-(\d+))?$/.exec(row.id);
  if (!match?.[1]) {
    return null;
  }
  return { prefix: match[1], first: Number(match[2]), last: Number(match[3] ?? match[2]) };
}
/** Lange offene Folgen werden für beide Seiten nur an den tatsächlichen Grenzen geteilt. */
function alignedIo(before: Array<Row>, after: Array<Row>) {
  const cuts = new Map<string, Set<number>>();
  for (const rows of [before, after]) {
    for (const row of rows) {
      const span = interval(row);
      if (!span) {
        continue;
      }
      const existing = cuts.get(span.prefix) ?? new Set<number>();
      existing.add(span.first);
      existing.add(span.last + 1);
      cuts.set(span.prefix, existing);
    }
  }
  const boundaries = new Map([...cuts].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
  const divide = (rows: Array<Row>) =>
    rows.flatMap((row) => {
      const span = interval(row);
      if (!span || span.first === span.last) {
        return [row];
      }
      const parts: Array<Row> = [];
      let from = span.first;
      for (const end of boundaries.get(span.prefix) ?? []) {
        if (end <= from) {
          continue;
        }
        if (end > span.last + 1) {
          break;
        }
        const last = end - 1;
        const id = span.prefix + from + (from === last ? "" : "-" + last);
        const number = from === last ? from : from + "–" + last;
        const label = row.label.slice(0, row.label.lastIndexOf(" · ") + 3) + number;
        const values = [...row.values];
        if (span.prefix.startsWith("I/O/")) {
          values[1] = label;
        } else {
          values[2] = number;
          values[3] = end - from;
        }
        parts.push({ id, label, values });
        from = end;
      }
      return parts;
    });
  return { rowsA: divide(before), rowsB: divide(after) };
}

/** Die explizite Paarung durch die Bearbeiter zählt, auch über mehrere Revisionen. */
type Ancestor = {
  id: string;
  pairs: ReadonlyArray<{
    action: "match" | "defer" | "remove";
    targetId?: string | undefined;
    previousId: string;
  }>;
};
export function siteIdentity(
  parents: ReadonlyMap<string, Ancestor>,
  planId: string,
  positionId: string,
) {
  const visited = new Set<string>();
  let plan = planId,
    position = positionId;
  while (!visited.has(plan)) {
    visited.add(plan);
    const parent = parents.get(plan);
    const pair = parent?.pairs.find((p) => p.action === "match" && p.targetId === position);
    if (!parent || !pair) {
      break;
    }
    plan = parent.id;
    position = pair.previousId;
  }
  return JSON.stringify([plan, position]);
}

/** FA-818. Inline verkettete Namen und Bildschirmpositionen sind keine Zeilenidentität. */
export function compareHandover(
  before: ReadonlyArray<HandoverSheet>,
  after: ReadonlyArray<HandoverSheet>,
): HandoverSheet {
  const result: HandoverSheet = {
    name: "Änderungen",
    columns: ["Vorgang", "Blatt", "Bezug", "Feld", "Vorher", "Nachher"],
    rows: [],
  };
  const old = new Map(before.map((s) => [s.name, s])),
    now = new Map(after.map((s) => [s.name, s]));
  for (const name of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(name),
      b = now.get(name);
    const { rowsA, rowsB } =
      name === "I-O" || name === "Offene Punkte"
        ? alignedIo(a?.rows ?? [], b?.rows ?? [])
        : { rowsA: a?.rows ?? [], rowsB: b?.rows ?? [] };
    const left = new Map(rowsA.map((r) => [r.id, r])),
      right = new Map(rowsB.map((r) => [r.id, r]));
    const l = new Map(a?.columns.map((c, i) => [c, i])),
      r = new Map(b?.columns.map((c, i) => [c, i]));
    for (const id of new Set([...left.keys(), ...right.keys()])) {
      const pre = left.get(id),
        post = right.get(id);
      const label = post?.label ?? pre?.label ?? name;
      if (!pre || !post) {
        result.rows.push(
          handoverRow(JSON.stringify([name, id]), label, [
            pre ? "Entfernt" : "Hinzugefügt",
            name,
            label,
            "Zeile",
            pre?.label ?? "–",
            post?.label ?? "–",
          ]),
        );
        continue;
      }
      for (const field of new Set([...l.keys(), ...r.keys()])) {
        const prev = pre.values[l.get(field) ?? -1],
          next = post.values[r.get(field) ?? -1];
        if (prev !== next) {
          result.rows.push(
            handoverRow(JSON.stringify([name, id, field]), label, [
              "Geändert",
              name,
              label,
              field,
              prev,
              next,
            ]),
          );
        }
      }
    }
  }
  return result;
}

export function handoverAlarm(row: {
  type: BacnetObjectType;
  address: number;
  notificationClass: number | null;
  unit: string | null;
  alarmDefinition: string | null;
}) {
  const { low, high, symbol, conflict } = alarmFields({
    type: row.type,
    unit: row.unit ?? undefined,
    alarmDefinition: row.alarmDefinition ?? undefined,
  });
  return {
    low: conflict ? null : low,
    high: conflict ? null : high,
    unit: conflict ? null : (symbol ?? null),
    conflict,
    measurementRange: null,
    notification: row.type === "NC" ? row.address : row.notificationClass,
  };
}
const states = { free: "Frei", used: "Belegt", reserved: "Reserve", invalid: "Ungültig" } as const;
export function handoverIo(
  needs: ReadonlyArray<IoNeed>,
  modules: ReadonlyArray<IoModule>,
  expired: ReadonlyArray<string>,
) {
  const balance = hardwareBalance(needs, modules, expired);
  const objects = new Map(needs.map((n) => [n.id, n]));
  const bound = new Map<string, Array<{ unit: IoModule; channel: IoChannel; ordinal: number }>>();
  const port = ["Steckplatz", "Modul", "Kanal", "Klemme", "Anschluss"];
  const channels: HandoverSheet = {
    name: "Kanäle",
    columns: [...port, "Typ", "Stand", "Object Name", "Nr."],
    rows: [],
  };
  const points: HandoverSheet = {
    name: "I-O",
    columns: ["Object Name", "Typ", "Nr.", "Anzahl", "Stand", ...port],
    rows: [],
  };
  const channelIssues: Array<{ id: string; label: string; message: string }> = [];
  for (const [m, unit] of modules.entries()) {
    for (const [i, channel] of unit.channels.entries()) {
      const state = balance.states[m]?.[i] ?? "invalid";
      const target = state === "used" ? channel.target : null;
      if (target) {
        const key = target.objectId + "/" + target.kind;
        const channelsForObject = bound.get(key) ?? [];
        channelsForObject.push({ unit, channel, ordinal: target.ordinal });
        bound.set(key, channelsForObject);
      }
      const id = unit.id + "/" + channel.id,
        label = unit.slot + " · " + channel.code;
      if (state === "invalid") {
        channelIssues.push({ id, label, message: "Ungültige Zuordnung prüfen." });
      }
      if (state === "used" && (!channel.terminal.trim() || !channel.connection.trim())) {
        channelIssues.push({ id, label, message: "Klemme oder Anschlussbezeichnung offen." });
      }
      channels.rows.push(
        handoverRow(id, label, [
          unit.slot,
          unit.label,
          channel.code,
          channel.terminal,
          channel.connection,
          channel.kind,
          states[state],
          target ? objects.get(target.objectId)?.name : "–",
          target?.ordinal ?? "–",
        ]),
      );
    }
  }
  const missing: Array<{ id: string; label: string }> = [];
  for (const { id: objectId, name, counts } of needs) {
    for (const kind of HW_POINTS) {
      const push = (
        ordinal: number,
        last: number,
        match?: { unit: IoModule; channel: IoChannel },
      ) => {
        const key = pointKey({ objectId, kind, ordinal }),
          id = last === ordinal ? key : key + "-" + last;
        const nr = ordinal === last ? ordinal : ordinal + "–" + last;
        const label = [name, kind, nr].join(" · ");
        if (!match) {
          missing.push({ id, label });
        }
        points.rows.push(
          handoverRow(id, label, [
            name,
            kind,
            nr,
            last - ordinal + 1,
            match ? "Belegt" : "Offen",
            match?.unit.slot,
            match?.unit.label,
            match?.channel.code,
            match?.channel.terminal,
            match?.channel.connection,
          ]),
        );
      };
      let first = 1;
      // Keine Expansion auf 32’767 Zeilen pro Typ bei grossen offenen Folgen.
      const gap = (end: number) => {
        if (end - first >= 9) {
          push(first, end);
        } else {
          for (let n = first; n <= end; n++) {
            push(n, n);
          }
        }
      };
      const used = bound.get(objectId + "/" + kind) ?? [];
      for (const match of used.sort((a, b) => a.ordinal - b.ordinal)) {
        gap(match.ordinal - 1);
        push(match.ordinal, match.ordinal, match);
        first = match.ordinal + 1;
      }
      gap(counts[kind]);
    }
  }
  return { points, channels, missing, channelIssues };
}

/** Die Aussage im gespeicherten Beschrieb bleibt stehen. Ein veralteter Bezug erfordert eine neue Bestätigung. */
export function handoverFunctions(
  items: ReadonlyArray<FunctionItem>,
  blocks: ReadonlyArray<FunctionBlock>,
  devices: ReadonlyArray<FunctionDevice>,
) {
  const sheet: HandoverSheet = {
    name: "Funktionen",
    columns: ["Funktion", "Anwendung", "Angabe", "Wert", "Stand"],
    rows: [],
  };
  const open: Array<{ id: string; label: string; problem: string }> = [];
  for (const [index, section] of functionSections(items, blocks).entries()) {
    const item = items[index];
    const refs = new Map(item?.references.map((r) => ["r/" + r.id, r.target]));
    for (const field of section.fields) {
      const target = refs.get(field.key);
      const stale =
        target &&
        !sameFunctionTarget(
          target,
          bindFunctionTarget(devices, target.deviceId, target.point?.id ?? null),
        );
      const status = stale ? "Bezug prüfen" : field.open ? "Offen" : "Erfasst";
      const id = section.id + "/" + field.key + (field.identity ? "/" + field.identity : "");
      const label = [section.name, index + 1, field.label].join(" · ");
      if (field.open || stale) {
        open.push({
          id,
          label,
          problem: stale
            ? "Gerät oder Datenpunkt geändert. Bezug im Funktionsbeschrieb prüfen."
            : "Angabe im Funktionsbeschrieb ergänzen.",
        });
      }
      sheet.rows.push(
        handoverRow(id, label, [
          section.name,
          index + 1,
          field.label,
          field.open ? null : field.value,
          status,
        ]),
      );
    }
  }
  return { sheet, open };
}
