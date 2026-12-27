import { hardwareLabel } from "../hardware-label.ts";
import type { PlanPosition, PlanRoom, PlanZone, Schematic } from "@infralink/domain";
import { snapshotDifference, HW_POINTS, planIo } from "@infralink/domain";
import { DeviceLabels } from "../labels/DeviceLabels.tsx";
import { DeviceSiteButton } from "./PlanPortfolio.tsx";
import type { LinkedDevice } from "../../api/plan-queries.ts";
import { Button, Field, Tag } from "../../design-system/index.ts";
import { PlanBalance, Quantity, PlanField } from "./PlanBalance.tsx";
import type { PlanAction, PlanLink, Selection } from "./plan-edit.ts";
import {
  focusRegion,
  positionStatus,
  newZone,
  refNumber,
  replaceItem,
  itemCount,
} from "./plan-edit.ts";

type Props = PlanAction & {
  readonly tenantId: string;
  readonly currentLinks: ReadonlyArray<PlanLink> | undefined;
  readonly drawing: Schematic;
  readonly selection: Selection;
  readonly page: number;
  readonly links: ReadonlyArray<PlanLink>;
  readonly dirty: boolean;
  readonly redraw: (room: PlanRoom) => void;
  readonly relocate: (position: PlanPosition) => void;
  readonly confirm: (p: PlanPosition) => void;
  readonly unlink: (p: PlanPosition, number: string, name: string | null) => void;
};

export function PlanProperties(props: Props) {
  const { selection, drawing, select } = props;
  const id = selection.kind === "overview" ? null : selection.id;
  const position = drawing.positions.find((p) => p.id === id);
  const zone = drawing.zones.find((z) => z.id === id);
  const room = drawing.rooms.find((r) => r.id === id);
  return (
    <aside
      id="plan-detail"
      tabIndex={-1}
      className="plan-aside"
      aria-label="Eigenschaften"
      key={selection.kind + (id ?? "")}
    >
      <div
        className={selection.kind === "overview" ? "plan-tools plan-overview-jump" : "plan-tools"}
      >
        <Button size="sm" className="plan-jump" onClick={() => focusRegion("plan-board")}>
          ↑ Zum Plan
        </Button>
        {selection.kind !== "overview" ? (
          <Button size="sm" variant="ghost" onClick={() => select({ kind: "overview" })}>
            ‹ Bilanz &amp; Klärfälle
          </Button>
        ) : null}
      </div>
      {selection.kind === "position" && position ? (
        <PositionFields {...props} position={position} />
      ) : selection.kind === "zone" && zone ? (
        <ZoneFields {...props} zone={zone} />
      ) : selection.kind === "room" && room ? (
        <RoomFields {...props} room={room} />
      ) : (
        <PlanBalance {...props} />
      )}
    </aside>
  );
}

function PositionFields({
  position: p,
  currentLinks,
  tenantId,
  editable,
  fieldState,
  drawing,
  change,
  links,
  dirty,
  confirm,
  unlink,
  select,
  relocate,
}: Props & { readonly position: PlanPosition }) {
  const update = (patch: Partial<PlanPosition>) =>
    change({ ...drawing, positions: replaceItem(drawing.positions, { ...p, ...patch }) });
  const link = links.find((l) => l.positionId === p.id);
  const today = currentLinks?.find((l) => l.positionId === p.id)?.device;
  const changed = link?.device && today ? snapshotDifference(link.device, today) : [];
  const zone = drawing.zones.find((z) => z.id === p.zoneId);
  const room = drawing.rooms.find((r) => r.id === zone?.roomId);
  const remove = () => {
    if (!link) {
      change({ ...drawing, positions: drawing.positions.filter((row) => row.id !== p.id) });
      select({ kind: "overview" });
    }
  };
  const number = refNumber(drawing.positions.indexOf(p));
  return (
    <>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>Position {number}</h3>
          <Tag>{positionStatus(link?.device)}</Tag>
        </div>
        <small>
          Seite {p.page} ·{" "}
          {fieldState("point")
            ? fieldState("point") === "conflict"
              ? "Ort im Konflikt · "
              : "Ort geändert · "
            : ""}
          {p.source ? "Erkannt als «" + p.source.symbol + "»" : "Manuell markiert"}
        </small>
        <fieldset disabled={!editable} className="plan-form">
          <PlanField
            state={fieldState("label")}
            label="Funktion"
            value={p.label}
            maxLength={200}
            required
            onChange={(e) => update({ label: e.target.value })}
          />
          <PlanField
            state={fieldState("bmk")}
            label="Plan-BMK"
            mono
            value={p.bmk}
            maxLength={160}
            placeholder="Noch offen"
            onChange={(e) => update({ bmk: e.target.value })}
          />
          <PlanField
            state={fieldState("zoneId")}
            label="Regelzone"
            value={p.zoneId ?? ""}
            options={[
              { value: "", label: "Ohne Regelzone" },
              ...drawing.zones.map((z, i) => ({
                value: z.id,
                label: refNumber(i) + " · " + z.name,
              })),
            ]}
            onChange={(e) => update({ zoneId: e.target.value || null })}
            hint={room ? "Planraum · " + room.name : undefined}
          />
        </fieldset>
        <div className="plan-actions">
          {editable ? (
            <Button size="sm" onClick={() => relocate(p)}>
              Verschieben
            </Button>
          ) : null}
          {zone ? (
            <Button size="sm" variant="ghost" onClick={() => select({ kind: "zone", id: zone.id })}>
              Zone öffnen
            </Button>
          ) : null}
        </div>
        {editable ? (
          <small>Ziehen oder die Nummer im Plan mit den Pfeiltasten verschieben.</small>
        ) : null}
      </section>
      <section className="plan-section">
        <h3>Vorbilanz</h3>
        <fieldset className="plan-form" disabled={!editable}>
          <div className="plan-split">
            <PlanField
              state={fieldState("signal")}
              label="Signalart"
              placeholder="Offen"
              maxLength={160}
              value={p.signal}
              onChange={(e) => update({ signal: e.target.value })}
            />
            <PlanField
              state={fieldState("communication")}
              label="Kommunikation"
              placeholder="Offen"
              maxLength={160}
              value={p.communication}
              onChange={(e) => update({ communication: e.target.value })}
            />
          </div>
          <div className="plan-io" role="group" aria-label="Geschätzte I/O">
            {HW_POINTS.map((k) => (
              <Quantity
                state={fieldState(k)}
                key={k}
                label={k}
                integer
                value={p.estimate[k]}
                change={(n) => update({ estimate: { ...p.estimate, [k]: n } })}
              />
            ))}
          </div>
          <small>Schätzung · Leer bedeutet unbekannt.</small>
          <PlanField
            state={fieldState("note")}
            label="Klärfall / Notiz"
            maxLength={2000}
            value={p.note}
            onChange={(e) => update({ note: e.target.value })}
          />
        </fieldset>
      </section>
      <section className="plan-section">
        <h3>Feldgerät</h3>
        {link ? (
          <small>
            {link.kind === "create" ? "Angelegt und verknüpft" : "Verknüpft"} ·{" "}
            {link.confirmedBy ?? "Ehemaliges Mitglied"} ·{" "}
            <time dateTime={link.confirmedAt}>
              {new Date(link.confirmedAt).toLocaleString("de-CH", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </time>
          </small>
        ) : null}
        {link?.device ? (
          <>
            {currentLinks ? <Tag>Archivstand · Gerät v{link.device.version}</Tag> : null}
            <DeviceInfo device={link.device} />
            {currentLinks ? (
              <details className="rev-changes">
                <summary>Heutigen Stand vergleichen</summary>
                {today ? (
                  <>
                    <p>
                      {!changed.length
                        ? "Gerät und Objekte unverändert"
                        : "Geändert · " + changed.join(", ")}{" "}
                      · v{today.version}
                    </p>
                    <DeviceInfo device={today} />
                  </>
                ) : (
                  <p>Heute in diesem Projekt nicht mehr verfügbar.</p>
                )}
              </details>
            ) : null}
            {!currentLinks ? (
              <DeviceLabels
                tenantId={tenantId}
                controllerId={link.device.controllerId}
                deviceId={link.device.id}
              />
            ) : null}
            {!currentLinks || today ? (
              <DeviceSiteButton
                tenantId={tenantId}
                deviceId={link.device.id}
                name={link.device.name}
              />
            ) : null}
          </>
        ) : link ? (
          currentLinks ? (
            <>
              <p>Beim Archivieren waren keine Gerätedaten verfügbar.</p>
              {today ? (
                <details className="rev-changes">
                  <summary>Heutiges Gerät anzeigen</summary>
                  <DeviceInfo device={today} />
                </details>
              ) : null}
            </>
          ) : (
            <p>Das zugeordnete Gerät ist in diesem Projekt nicht mehr verfügbar.</p>
          )
        ) : (
          <>
            <p>Noch nicht übernommen. Die Plan-BMK bleibt eine Angabe im Schema.</p>
            {editable ? (
              <Button variant="accent" disabled={dirty} onClick={() => confirm(p)}>
                Gerät zuordnen
              </Button>
            ) : null}
            {dirty && editable ? <small>Vor der Zuordnung alle Änderungen speichern.</small> : null}
          </>
        )}
        {link && editable ? (
          <>
            <Button
              variant="ghost"
              disabled={dirty}
              onClick={() => unlink(p, number, link.device?.name ?? null)}
            >
              Verknüpfung lösen
            </Button>
            {dirty ? <small>Vor dem Lösen alle Änderungen speichern.</small> : null}
          </>
        ) : null}
        {!link && editable ? (
          <Button icon="trash" variant="ghost" size="sm" onClick={remove}>
            Position verwerfen
          </Button>
        ) : null}
      </section>
    </>
  );
}

function DeviceInfo({ device }: { readonly device: LinkedDevice }) {
  const counts = planIo([], [device]);
  return (
    <>
      <strong className="plan-code">{device.name}</strong>
      <p>
        Anlage {device.buildingGroup} {device.plantCode} · {device.plantName}
        <br />
        SPS {device.controllerLetter} {device.controllerDescription}
      </p>
      <p>
        Raum-Nr. {device.roomNumber ?? "offen"} · BMK {device.bmk ?? "offen"}
        <br />
        {device.templatePattern} · Version {device.templateVersion}
      </p>
      <strong>Bestätigt · {HW_POINTS.map((k) => counts.confirmed[k] + " " + k).join(" · ")}</strong>
      <details>
        <summary>{itemCount(device.objects.length, "BACnet-Objekt")}</summary>
        {device.objects.map((o) => (
          <p key={o.id}>
            <span className="plan-code">{o.objectName}</span>
            <br />
            {o.description}
            <br />
            Einheit {o.unit ?? "offen"} · Objekt-BMK{" "}
            <span className="il-mono">{o.bmk ?? "offen"}</span>
            <br />
            {hardwareLabel(o.hwPoints) || "Keine Hardware"}
          </p>
        ))}
      </details>
    </>
  );
}

function RoomFields({
  room,
  editable,
  fieldState,
  drawing,
  change,
  select,
  redraw,
}: Props & { readonly room: PlanRoom }) {
  const update = (patch: Partial<PlanRoom>) =>
    change({ ...drawing, rooms: replaceItem(drawing.rooms, { ...room, ...patch }) });
  const zones = drawing.zones.filter((z) => z.roomId === room.id);
  function add() {
    const zone = newZone(room);
    change({ ...drawing, zones: [...drawing.zones, zone] });
    select({ kind: "zone", id: zone.id });
  }
  function remove() {
    change({ ...drawing, rooms: drawing.rooms.filter((r) => r.id !== room.id) });
    select({ kind: "overview" });
  }
  return (
    <>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>Planraum</h3>
          <Tag>Seite {room.page}</Tag>
        </div>
        <fieldset className="plan-form" disabled={!editable}>
          <PlanField
            state={fieldState("name")}
            label="Name im Plan"
            value={room.name}
            maxLength={200}
            required
            onChange={(e) => update({ name: e.target.value })}
            hint="Unabhängig von der offiziellen Raum-Nr."
          />
          <div className="plan-split">
            <Quantity
              state={fieldState("supply")}
              label="Zuluft (m³/h)"
              value={room.supply}
              change={(supply) => update({ supply })}
            />
            <Quantity
              state={fieldState("extract")}
              label="Abluft (m³/h)"
              value={room.extract}
              change={(extract) => update({ extract })}
            />
          </div>
          <Button data-plan-field={fieldState("outline")} onClick={() => redraw(room)}>
            {room.outline.length ? "Umriss neu zeichnen" : "Umriss zeichnen"}
          </Button>
        </fieldset>
      </section>
      <section className="plan-section">
        <h3>Regelzonen</h3>
        {zones.length === 0 ? (
          <p>Ohne Regelzone. Dieser Raum zählt in der Luftbilanz mit.</p>
        ) : null}
        {zones.map((z) => (
          <Button key={z.id} onClick={() => select({ kind: "zone", id: z.id })}>
            {z.name} ›
          </Button>
        ))}
        {editable ? (
          <Button icon="plus" variant="ghost" onClick={add}>
            Regelzone ergänzen
          </Button>
        ) : null}
        {!zones.length && editable ? (
          <Button variant="ghost" size="sm" icon="trash" onClick={remove}>
            Planraum verwerfen
          </Button>
        ) : null}
      </section>
    </>
  );
}

function ZoneFields({
  zone,
  editable,
  fieldState,
  drawing,
  change,
  select,
}: Props & { readonly zone: PlanZone }) {
  const update = (patch: Partial<PlanZone>) =>
    change({ ...drawing, zones: replaceItem(drawing.zones, { ...zone, ...patch }) });
  const positions = drawing.positions.filter((p) => p.zoneId === zone.id);
  const room = drawing.rooms.find((r) => r.id === zone.roomId);
  function attach(id: string) {
    change({
      ...drawing,
      positions: drawing.positions.map((p) => (p.id === id ? { ...p, zoneId: zone.id } : p)),
    });
  }
  return (
    <>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>Regelzone</h3>
          <Tag>{itemCount(positions.length, "Gerät")}</Tag>
        </div>
        <fieldset className="plan-form" disabled={!editable}>
          <PlanField
            state={fieldState("name")}
            label="Zonenname"
            value={zone.name}
            maxLength={200}
            required
            onChange={(e) => update({ name: e.target.value })}
          />
          <PlanField
            state={fieldState("roomId")}
            label="Planraum"
            value={zone.roomId ?? ""}
            options={[
              { value: "", label: "Kein Raum" },
              ...drawing.rooms.map((r) => ({ value: r.id, label: r.name + " · S. " + r.page })),
            ]}
            onChange={(e) => update({ roomId: e.target.value || null })}
          />
        </fieldset>
        {room ? (
          <Button size="sm" onClick={() => select({ kind: "room", id: room.id })}>
            Planraum öffnen
          </Button>
        ) : null}
        <small>Die Zuordnung ändert keine Raum- oder Zonencodes der Anlage.</small>
      </section>
      <section className="plan-section">
        <h3>Zugeordnete Geräte</h3>
        {drawing.positions.map((p, i) =>
          p.zoneId === zone.id ? (
            <Button
              key={p.id}
              className="plan-question"
              variant="ghost"
              onClick={() => select({ kind: "position", id: p.id })}
            >
              {refNumber(i)} · {p.bmk || p.label}
            </Button>
          ) : null,
        )}
        {!positions.length ? <p>Diese Zone hat noch keine Geräte.</p> : null}
        {editable ? (
          <Field
            label="Position in diese Zone verschieben"
            value=""
            onChange={(e) => attach(e.target.value)}
            options={[
              { label: "Position auswählen …", value: "" },
              ...drawing.positions.flatMap((p, i) =>
                p.zoneId === zone.id
                  ? []
                  : [
                      {
                        value: p.id,
                        label:
                          refNumber(i) +
                          " · " +
                          (p.bmk || p.label) +
                          " · " +
                          (drawing.zones.find((z) => z.id === p.zoneId)?.name ?? "Ohne Zone"),
                      },
                    ],
              ),
            ]}
          />
        ) : null}
        {editable && !positions.length ? (
          <Button
            variant="ghost"
            size="sm"
            icon="trash"
            onClick={() => {
              change({ ...drawing, zones: drawing.zones.filter((z) => z.id !== zone.id) });
              select({ kind: "overview" });
            }}
          >
            Leere Zone verwerfen
          </Button>
        ) : null}
      </section>
    </>
  );
}
