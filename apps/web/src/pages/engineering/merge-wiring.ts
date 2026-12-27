import type { ModuleInput, ChannelInput } from "../../api/hardware-queries.ts";
import { compareFields } from "../../drafts/merge-fields.ts";
import type { Decisions } from "../../drafts/merge-fields.ts";
import { pointText } from "./hardware-edit.ts";

const insertedFields = (c: ChannelInput) =>
  2 +
  Number(Boolean(c.terminal)) +
  Number(Boolean(c.connection)) +
  Number(c.reserve) +
  Number(Boolean(c.target));

export function mergeWiring(
  base: Array<ModuleInput>,
  mine: Array<ModuleInput>,
  theirs: Array<ModuleInput>,
  decisions: Decisions = {},
  names: ReadonlyMap<string, string> = new Map(),
) {
  const { rows, field, summary } = compareFields(decisions);
  const point = (target: ChannelInput["target"]) =>
    target ? pointText(target, names) : "Nicht belegt";
  const describeChannel = (c: ChannelInput) =>
    [c.code, c.kind, c.terminal, c.connection, c.reserve ? "Reserve" : point(c.target)]
      .filter(Boolean)
      .join(" · ");
  const describeModule = (m: ModuleInput) =>
    [m.slot, m.label, ...m.channels.map(describeChannel)].join(" · ");
  const modules = rows(
    "module",
    { base, mine, theirs },
    (m) => "Modul " + m.slot,
    describeModule,
    (key, items) => {
      const { base: old, mine: local, theirs: latest } = items;
      const title = old.slot + " · ";
      const channels = rows(
        key,
        { base: old.channels, mine: local.channels, theirs: latest.channels },
        (c) => title + "Kanal " + c.code,
        describeChannel,
        (path, triple) => {
          const { base: a, mine: b, theirs: c } = triple;
          function value<K extends Exclude<keyof ChannelInput, "id">>(
            attr: K,
            label: string,
            render?: (v: ChannelInput[K]) => string,
          ) {
            return field(
              path + "/" + attr,
              title + "Kanal " + a.code + " · " + label,
              { base: a[attr], mine: b[attr], theirs: c[attr] },
              render,
            );
          }
          return {
            id: a.id,
            code: value("code", "Nummer"),
            kind: value("kind", "Typ"),
            terminal: value("terminal", "Klemme"),
            connection: value("connection", "Anschluss"),
            reserve: value("reserve", "Reserve"),
            target: value("target", "Punkt", point),
          };
        },
        insertedFields,
      );
      return {
        id: old.id,
        slot: field(key + "/slot", title + "Steckplatz", {
          base: old.slot,
          mine: local.slot,
          theirs: latest.slot,
        }),
        label: field(key + "/label", title + "Modul", {
          base: old.label,
          mine: local.label,
          theirs: latest.label,
        }),
        channels,
      };
    },
    (m) => 2 + m.channels.reduce((n, c) => n + insertedFields(c), 0),
  );
  return { modules, ...summary() };
}
