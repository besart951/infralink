import type { Schematic } from "@infralink/domain";
import { useEffect, useRef, useState } from "react";
import { Button, SearchInput, Tag } from "../../design-system/index.ts";
import { ink } from "./annotations.ts";
import type { PlanLink, Selection } from "./plan-edit.ts";
import { refNumber, roomZone, zoneIndex, itemCount } from "./plan-edit.ts";

const views = [
  ["position", "Geräte"],
  ["room", "Räume"],
  ["zone", "Zonen"],
] as const;
type View = (typeof views)[number][0];
type Props = {
  readonly drawing: Schematic;
  readonly changes: ReadonlySet<string> | undefined;
  readonly links: ReadonlyArray<PlanLink>;
  readonly selection: Selection;
  readonly select: (selection: Selection) => void;
  readonly editable: boolean;
  readonly addRoom: () => void;
  readonly addZone: () => void;
};

export function PlanNavigator({
  drawing,
  changes,
  links,
  selection,
  select,
  editable,
  addRoom,
  addZone,
}: Props) {
  const active = selection.kind === "overview" ? undefined : selection;
  const [filter, setFilter] = useState<{ current: Selection; kind: View; search: string }>();
  const kind = filter?.current === selection ? filter.kind : (active?.kind ?? "position");
  const search = filter?.current === selection ? filter.search : "";
  const query = search.trim().toLowerCase();
  const list = useRef<HTMLUListElement>(null);
  const linked = new Map(links.map((l) => [l.positionId, l.device]));
  const rooms = new Map(drawing.rooms.map((room) => [room.id, room.name]));
  const zones = new Map(drawing.zones.map((zone) => [zone.id, zone.name]));
  const counts = {
    position: drawing.positions.length,
    room: drawing.rooms.length,
    zone: drawing.zones.length,
  };
  useEffect(() => {
    if (active?.kind === kind) {
      list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [active, kind]);
  const entries =
    kind === "position"
      ? drawing.positions.map((p, index) => {
          const device = linked.get(p.id);
          return {
            id: p.id,
            title: p.bmk || p.label,
            number: refNumber(index),
            color: zoneIndex(drawing, p.zoneId),
            detail:
              device?.name ??
              [p.bmk ? p.label : null, p.zoneId ? zones.get(p.zoneId) : "Ohne Regelzone"]
                .filter(Boolean)
                .join(" · "),
            page: p.page,
            linked: !!device,
          };
        })
      : kind === "room"
        ? drawing.rooms.map((room, index) => ({
            id: room.id,
            title: room.name,
            number: refNumber(index),
            color: roomZone(drawing, room.id),
            detail:
              drawing.zones
                .flatMap((z, i) =>
                  z.roomId === room.id
                    ? ["Zone " + refNumber(i) + (z.name === room.name ? "" : " · " + z.name)]
                    : [],
                )
                .join(", ") || "Ohne Regelzone",
            page: room.page,
            linked: false,
          }))
        : drawing.zones.map((zone, index) => ({
            id: zone.id,
            title: zone.name,
            number: refNumber(index),
            color: index,
            linked: false,
            page: null,
            detail: [
              zone.roomId
                ? rooms.get(zone.roomId) === zone.name
                  ? null
                  : rooms.get(zone.roomId)
                : "Ohne Raum",
              itemCount(drawing.positions.filter((p) => p.zoneId === zone.id).length, "Gerät"),
            ]
              .filter(Boolean)
              .join(" · "),
          }));
  const shown = entries.filter((e) =>
    (e.number + " " + e.title + " " + e.detail).toLowerCase().includes(query),
  );
  return (
    <nav className="plan-nav" aria-label="Planinhalt">
      <div className="plan-nav-head">
        <div className="plan-filter" role="group" aria-label="Planinhalt anzeigen">
          {views.map(([value, title]) => (
            <Button
              size="sm"
              variant="ghost"
              key={value}
              aria-pressed={kind === value}
              onClick={() => {
                setFilter({ current: selection, kind: value, search: "" });
              }}
            >
              {title} {counts[value]}
            </Button>
          ))}
        </div>
        <SearchInput
          label="Plan durchsuchen"
          value={search}
          placeholder="Nummer, Name oder BMK"
          onChange={(event) => setFilter({ current: selection, kind, search: event.target.value })}
        />
      </div>
      <ul ref={list} className="plan-items">
        {shown.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="plan-item"
              aria-current={active?.id === entry.id && active.kind === kind ? "true" : undefined}
              onClick={() => select({ kind, id: entry.id })}
            >
              <span className="plan-ref" style={{ background: ink(entry.color) }}>
                {entry.number}
              </span>
              <span className="plan-item-text">
                <strong>
                  {changes?.has(kind + ":" + entry.id) ? (
                    <span className="plan-warning">Geändert · </span>
                  ) : null}
                  {entry.title}
                </strong>
                <small>
                  {entry.page && drawing.pages.length > 1 ? "S. " + entry.page + " · " : ""}
                  {entry.detail}
                </small>
              </span>
              {entry.linked ? (
                <span className="plan-linked" aria-label="Verknüpft">
                  ✓
                </span>
              ) : null}
            </button>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="plan-empty">{query ? "Kein Treffer." : "Noch keine Einträge."}</li>
        ) : null}
      </ul>
      {editable && kind !== "position" ? (
        <div className="plan-tools">
          <Button size="sm" icon="plus" onClick={kind === "room" ? addRoom : addZone}>
            {kind === "room" ? "Planraum" : "Regelzone"} ergänzen
          </Button>
        </div>
      ) : null}
      <Button
        variant="ghost"
        className="plan-summary-link"
        aria-pressed={!active}
        onClick={() => select({ kind: "overview" })}
      >
        Bilanz &amp; Klärfälle{" "}
        <Tag variant="count">
          {links.filter((l) => l.device).length} / {counts.position}
        </Tag>
      </Button>
    </nav>
  );
}
