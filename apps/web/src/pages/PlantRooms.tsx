import type { paths } from "@infralink/api-client";
import { formatRoomCode, ROOM_KINDS, suggestRoomIndex, suggestRoomNumber } from "@infralink/domain";
import type { RoomKind } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { reviewsKey } from "../api/review-queries.ts";
import { plantRoomsQuery, roomDevicesQuery, structureKey } from "../api/structure-queries.ts";
import { Button, Dialog, Field, Tag } from "../design-system/index.ts";
import { LoadError } from "../feedback/LoadError.tsx";
import { useNotify } from "../feedback/toaster.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";

type Room =
  paths["/plants/{id}/rooms"]["get"]["responses"][200]["content"]["application/json"][number];
type Device =
  paths["/rooms/{id}/devices"]["get"]["responses"][200]["content"]["application/json"][number];
type Props = {
  readonly tenantId: string;
  readonly plant: { readonly id: string; readonly number: string };
  readonly canEdit: boolean;
  readonly onClose: () => void;
};
type Target = { kind: RoomKind; code: string; room?: Room };

const kinds = { R: "Raum", Z: "Zone" } as const;

export function PlantRooms({ tenantId, plant, canEdit, onClose }: Props) {
  const rooms = useQuery(plantRoomsQuery(tenantId, plant.id));
  const [target, setTarget] = useState<Target>();
  if (canEdit && target) {
    const current = rooms.data?.find((row) => row.id === target.room?.id);
    return (
      <RoomForm
        tenantId={tenantId}
        plant={plant}
        target={target}
        stale={target.room?.version !== current?.version}
        onBack={() => setTarget(undefined)}
      />
    );
  }
  return (
    <Dialog
      open
      wide
      title={`Räume und Zonen · ${plant.number}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Fertig</Button>}
    >
      {rooms.isError ? (
        <LoadError error={rooms.error} onRetry={() => void rooms.refetch()} />
      ) : !rooms.data ? (
        <p role="status">Räume werden geladen …</p>
      ) : (
        <div className="app-preview">
          {canEdit ? (
            <div className="app-actions app-room-actions">
              {ROOM_KINDS.map((kind) => {
                const next = suggestRoomIndex(
                  kind,
                  rooms.data.filter((row) => row.kind === kind).map((row) => row.index),
                );
                if (!next.ok) {
                  return <span key={kind}>{kinds[kind]} · Alle Kürzel belegt</span>;
                }
                const code = formatRoomCode(kind, next.value);
                return (
                  <Button key={kind} icon="plus" onClick={() => setTarget({ kind, code })}>
                    {kinds[kind]} {code} anlegen
                  </Button>
                );
              })}
            </div>
          ) : null}
          {rooms.data.length === 0 ? (
            <p>Für diese Anlage sind noch keine Räume oder Zonen erfasst.</p>
          ) : (
            <TableScroll label="Räume und Zonen">
              <table className="il-table app-table">
                <thead>
                  <tr>
                    <th scope="col">Kürzel</th>
                    <th scope="col">Raum-Nr.</th>
                    <th scope="col">Bezeichnung</th>
                    {canEdit ? (
                      <th scope="col">
                        <span className="il-visually-hidden">Aktion</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {rooms.data.map((room) => (
                    <tr key={room.id}>
                      <td className="il-mono">{room.code}</td>
                      <td>{room.numberConfirmed ? room.roomNumber : <Tag>Offen</Tag>}</td>
                      <td>{room.numberConfirmed && room.name ? room.name : "–"}</td>
                      {canEdit ? (
                        <td>
                          <Button
                            size="sm"
                            aria-label={
                              room.code + (room.numberConfirmed ? " bearbeiten" : " prüfen")
                            }
                            onClick={() => setTarget({ code: room.code, kind: room.kind, room })}
                          >
                            {room.numberConfirmed ? "Bearbeiten" : "Prüfen"}
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </div>
      )}
    </Dialog>
  );
}

type EditProps = Pick<Props, "tenantId" | "plant"> & {
  readonly target: Target;
  readonly stale: boolean;
  readonly onBack: () => void;
};

function RoomForm({ tenantId, plant, target: { kind, code, room }, stale, onBack }: EditProps) {
  const form = useId();
  const client = useQueryClient();
  const notify = useNotify();
  const devices = useQuery(roomDevicesQuery(tenantId, room?.id ?? ""));
  const rows = devices.data ?? [];
  const [name, setName] = useState(room?.numberConfirmed ? room.name : "");
  const [input, setInput] = useState(room?.numberConfirmed ? room.roomNumber : "");
  const number = input.trim();
  const [selected, setSelected] = useState<ReadonlyArray<Pick<Device, "id" | "version">>>([]);
  const suggestion =
    room && !room.numberConfirmed
      ? suggestRoomNumber(rows.map((row) => row.textIndividual ?? ""))
      : null;
  const eligible = rows.filter((row) => row.canEdit && number !== "" && row.roomNumber !== number);
  const invalid = selected.some(
    (entry) => !eligible.some((row) => row.id === entry.id && row.version === entry.version),
  );
  const save = useMutation({
    mutationFn: async () => {
      const header = tenantHeader(tenantId);
      const data = { roomNumber: number, name: name.trim() };
      return room
        ? unwrap(
            await api.PATCH("/rooms/{id}", {
              params: { path: { id: room.id }, header },
              body: {
                ...data,
                version: room.version,
                devices: selected.map(({ id, version }) => ({ id, version })),
              },
            }),
          )
        : unwrap(
            await api.POST("/plants/{id}/rooms", {
              params: { path: { id: plant.id }, header },
              body: { ...data, kind },
            }),
          );
    },
    onSuccess: async (saved) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: structureKey(tenantId) }),
        client.invalidateQueries({ queryKey: reviewsKey(tenantId) }),
      ]);
      notify(
        room
          ? `${saved.code} gespeichert · ${selected.length} Feldgeräte geändert`
          : `${saved.code} angelegt`,
        "ok",
      );
      onBack();
    },
    onError: () => client.invalidateQueries({ queryKey: structureKey(tenantId) }),
  });
  const unchanged =
    room?.numberConfirmed &&
    room.roomNumber === number &&
    room.name === name.trim() &&
    selected.length === 0;
  const disabled =
    save.isPending ||
    stale ||
    invalid ||
    unchanged ||
    !number ||
    (!room && !name.trim()) ||
    (room !== undefined && !devices.isSuccess);
  return (
    <Dialog
      open
      wide={!!room}
      title={`${kinds[kind]} ${code} · ${plant.number}`}
      onClose={onBack}
      footer={
        <>
          <Button onClick={onBack} disabled={save.isPending}>
            Abbrechen
          </Button>
          <Button variant="primary" type="submit" form={form} disabled={disabled}>
            {room ? "Alle speichern" : "Anlegen"}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="app-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) {
            save.mutate();
          }
        }}
      >
        <div className="app-form app-form-grid">
          <Field
            label="Raum-Nr."
            required
            mono
            value={input}
            maxLength={40}
            onChange={(event) => {
              setInput(event.target.value);
              setSelected([]);
            }}
          />
          <Field
            label="Bezeichnung"
            required={!room}
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {room && !room.numberConfirmed ? (
          <div className="app-preview">
            {room.roomNumber ? <p>Ungeprüfter B5-Altwert «{room.roomNumber}»</p> : null}
            {suggestion ? (
              <div className="app-actions app-room-actions">
                Vorschlag aus Gerätetexten
                <Button
                  size="sm"
                  disabled={number === suggestion}
                  onClick={() => {
                    setInput(suggestion);
                    setSelected([]);
                  }}
                >
                  {suggestion} übernehmen
                </Button>
              </div>
            ) : devices.isSuccess ? (
              <p>
                Keine eindeutige Nummer in den Gerätetexten. Bitte die Raum-Nr. prüfen und
                eintragen.
              </p>
            ) : null}
          </div>
        ) : null}
        {room ? (
          devices.isError ? (
            <LoadError error={devices.error} onRetry={() => void devices.refetch()} />
          ) : devices.isPending ? (
            <p role="status">Vorschau wird geladen …</p>
          ) : rows.length === 0 ? (
            <p>Diesem Kürzel sind noch keine Feldgeräte zugeordnet.</p>
          ) : (
            <>
              <div className="app-section-head app-room-actions">
                <h2 className="il-panel-label" aria-live="polite">
                  Feldgeräte · {selected.length} von {rows.length} ausgewählt
                </h2>
                <Button
                  size="sm"
                  disabled={eligible.length === 0 && selected.length === 0}
                  onClick={() =>
                    setSelected(invalid || selected.length === eligible.length ? [] : eligible)
                  }
                >
                  {invalid || (selected.length > 0 && selected.length === eligible.length)
                    ? "Auswahl aufheben"
                    : "Alle auswählen"}
                </Button>
              </div>
              <p className="app-note">
                Nur ausgewählte Geräte erhalten die Raum-Nr. Gerätetexte und Objektnamen bleiben
                erhalten.
              </p>
              <TableScroll label="Vorschau der Raumnummern">
                <table className="il-table app-table app-room-preview">
                  <thead>
                    <tr>
                      <th scope="col">Feldgerät</th>
                      <th scope="col">Individueller Text</th>
                      <th scope="col">Bisher</th>
                      <th scope="col">Nach Speichern</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const checked = selected.some((entry) => entry.id === row.id);
                      const label = row.gaDevice + " " + row.tag;
                      return (
                        <tr key={row.id}>
                          <td>
                            <label className="il-mono">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!checked && !eligible.includes(row)}
                                onChange={() =>
                                  setSelected(
                                    checked
                                      ? selected.filter((entry) => entry.id !== row.id)
                                      : [...selected, row],
                                  )
                                }
                              />{" "}
                              {label}
                            </label>
                            {row.textIndividual ? (
                              <span className="app-room-text il-field-hint">
                                {row.textIndividual}
                              </span>
                            ) : null}
                            {!row.canEdit ? (
                              <span className="il-field-hint app-row-issue">
                                {row.lockedBy
                                  ? `Wird bearbeitet von ${row.lockedBy}`
                                  : "Nur lesbar"}
                              </span>
                            ) : null}
                          </td>
                          <td>{row.textIndividual || "–"}</td>
                          <td className="il-mono">{row.roomNumber || "–"}</td>
                          <td className="il-mono">
                            {checked ? <strong>{number}</strong> : "Unverändert"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            </>
          )
        ) : null}
        <p className="il-field-error app-form-alert" role="alert">
          {stale
            ? "Der Raum wurde inzwischen geändert. Bitte abbrechen und erneut öffnen."
            : invalid
              ? "Die Geräte haben sich geändert. Bitte die Auswahl erneut prüfen."
              : save.isError
                ? (problemOf(save.error)?.message ??
                  "Speichern fehlgeschlagen. Bitte erneut versuchen.")
                : ""}
        </p>
      </form>
    </Dialog>
  );
}
