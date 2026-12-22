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
import type { FormState } from "../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../drafts/DraftFormDialog.tsx";
import { useListDraft } from "../drafts/use-list-draft.ts";
import { StructureDraftField } from "./StructureDraftField.tsx";
import { useTablePage } from "../shell/use-table-page.tsx";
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
  readonly onStateChange?: ((state: FormState) => void) | undefined;
  readonly onClose: () => void;
};
type Target = { kind: RoomKind; code: string; room?: Room };

const kinds = { R: "Raum", Z: "Zone" } as const;

export function PlantRooms({ tenantId, plant, canEdit, onStateChange, onClose }: Props) {
  const rooms = useQuery(plantRoomsQuery(tenantId, plant.id));
  const roomPage = useTablePage(rooms.data ?? [], "Raum- und Zonenliste");
  const [target, setTarget] = useState<Target>();
  if (canEdit && target) {
    const current = rooms.data?.find((row) => row.id === target.room?.id);
    return (
      <RoomForm
        tenantId={tenantId}
        plant={plant}
        target={target}
        current={current}
        onStateChange={onStateChange}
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
            <>
              {roomPage.navigation}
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
                    {roomPage.items.map((room) => (
                      <tr key={room.id}>
                        <td className="il-mono">{room.code}</td>
                        <td className="il-mono">
                          {room.numberConfirmed ? room.roomNumber : <Tag>Offen</Tag>}
                        </td>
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
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

type EditProps = Pick<Props, "tenantId" | "plant" | "onStateChange"> & {
  readonly target: Target;
  readonly current: Room | undefined;
  readonly onBack: () => void;
};

function RoomForm({
  tenantId,
  plant,
  target: { kind, code, room: initial },
  current,
  onStateChange,
  onBack,
}: EditProps) {
  const room = current ?? initial;
  const missing = !!initial && !current;
  const form = useId();
  const client = useQueryClient();
  const notify = useNotify();
  const devices = useQuery(roomDevicesQuery(tenantId, room?.id ?? ""));
  const rows = devices.data ?? [];
  const devicePage = useTablePage(rows, "Vorschau der Raumnummern");
  const id = room?.id ?? code;
  const row = {
    id,
    version: room?.version ?? 0,
    name: room?.numberConfirmed ? room.name : "",
    roomNumber: room?.numberConfirmed ? room.roomNumber : "",
  };
  const draft = useListDraft<"roomNumber" | "name">();
  const name = draft.value(id, row, "name");
  const input = draft.value(id, row, "roomNumber");
  const number = input.trim();
  const conflict = draft.isConflict(id, row, "name") || draft.isConflict(id, row, "roomNumber");
  const [selection, setSelection] = useState<{
    readonly number: string;
    readonly versions: ReadonlyMap<string, number>;
  }>();
  const selected = selection?.versions ?? new Map<string, number>();
  function setInput(value: string) {
    draft.set(id, row, "roomNumber", value);
    setSelection(undefined);
  }
  function toggle(device: Device) {
    const versions = new Map(selected);
    if (versions.has(device.id)) {
      versions.delete(device.id);
    } else {
      versions.set(device.id, device.version);
    }
    setSelection(versions.size ? { number: selection?.number ?? number, versions } : undefined);
  }
  const suggestion =
    room && !room.numberConfirmed
      ? suggestRoomNumber(rows.map((row) => row.textIndividual ?? ""))
      : null;
  const eligible = new Map(
    rows
      .filter((device) => device.canEdit && number !== "" && device.roomNumber !== number)
      .map((device) => [device.id, device.version]),
  );
  const invalid =
    !!selection &&
    (selection.number !== number ||
      Array.from(selected).some(([key, version]) => eligible.get(key) !== version));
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
                devices: Array.from(selected, ([id, version]) => ({ id, version })),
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
          ? `${saved.code} gespeichert · ${selected.size} Feldgeräte geändert`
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
    selected.size === 0;
  const disabled =
    save.isPending ||
    missing ||
    conflict ||
    invalid ||
    unchanged ||
    !number ||
    (!room && !name.trim()) ||
    (room !== undefined && !devices.isSuccess);
  const fieldProps = { row, draft, onResolved: save.reset, saving: save.isPending };
  return (
    <DraftFormDialog
      dirty={draft.dirtyCount > 0 || selected.size > 0}
      onStateChange={onStateChange}
      saving={save.isPending}
      wide={!!room}
      title={`${kinds[kind]} ${code} · ${plant.number}`}
      onClose={onBack}
      submit={
        <Button variant="primary" type="submit" form={form} disabled={disabled}>
          {room ? "Alle speichern" : "Anlegen"}
        </Button>
      }
    >
      <form
        id={form}

        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) {
            save.mutate();
          }
        }}
      >
        <fieldset className="app-form app-fieldset" disabled={save.isPending}>
          <p className="app-note">
            {code} ist das Kürzel in Anlage {plant.number}. Die Raum-Nr. bezeichnet den physischen
            Standort.
          </p>
          <div className="app-form app-form-grid">
            <StructureDraftField
              {...fieldProps}
              field="roomNumber"
              label="Raum-Nr."
              onTakeTheirs={() => setSelection(undefined)}
            >
              <Field
                label="Raum-Nr."
                required
                mono
                value={input}
                maxLength={40}
                onChange={(event) => setInput(event.target.value)}
              />
            </StructureDraftField>
            <StructureDraftField {...fieldProps} field="name" label="Bezeichnung">
              <Field
                label="Bezeichnung"
                required={!room}
                value={name}
                maxLength={120}
                onChange={(event) => draft.set(id, row, "name", event.target.value)}
              />
            </StructureDraftField>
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
                    onClick={() => setInput(suggestion)}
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
                    Feldgeräte · {selected.size} von {rows.length} ausgewählt
                  </h2>
                  <Button
                    size="sm"
                    disabled={eligible.size === 0 && selected.size === 0}
                    onClick={() =>
                      setSelection(
                        invalid || selected.size === eligible.size
                          ? undefined
                          : { number, versions: eligible },
                      )
                    }
                  >
                    {invalid || (selected.size > 0 && selected.size === eligible.size)
                      ? "Auswahl aufheben"
                      : "Alle auswählen"}
                  </Button>
                </div>
                <p className="app-note">
                  Nur ausgewählte Geräte erhalten die Raum-Nr. Gerätetexte, Montageorte und
                  Objektnamen bleiben erhalten.
                </p>
                {devicePage.navigation}
                <TableScroll label="Vorschau der Raumnummern">
                  <table className="il-table app-table app-room-preview">
                    <thead>
                      <tr>
                        <th scope="col">Feldgerät</th>
                        <th scope="col">Gerätetext (R)</th>
                        <th scope="col">Montageort (BB)</th>
                        <th scope="col">Bisher</th>
                        <th scope="col">Nach Speichern</th>
                      </tr>
                    </thead>
                    <tbody>
                      {devicePage.items.map((row) => {
                        const checked = selected.has(row.id);
                        const label = row.gaDevice + " " + row.tag;
                        const previous = row.unverifiedRoomNumber
                          ? row.unverifiedRoomNumber + " · ungeprüft"
                          : row.roomNumber || "–";
                        return (
                          <tr key={row.id}>
                            <td>
                              <label className="il-mono">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!checked && (invalid || !eligible.has(row.id))}
                                  onChange={() => toggle(row)}
                                />{" "}
                                {label}
                              </label>
                              {row.textIndividual ? (
                                <span className="app-room-text il-field-hint">
                                  Gerätetext (R) · {row.textIndividual}
                                </span>
                              ) : null}
                              {row.mountingLocation ? (
                                <span className="app-room-text il-field-hint">
                                  Montageort (BB) · {row.mountingLocation}
                                </span>
                              ) : null}
                              <span className="app-room-result il-mono">
                                Bisher {previous}
                                {checked ? <strong> → Neu {selection?.number}</strong> : null}
                              </span>
                              {!row.canEdit ? (
                                <span className="il-field-hint app-row-issue">
                                  {row.lockedBy
                                    ? `Wird bearbeitet von ${row.lockedBy}`
                                    : "Nur lesbar"}
                                </span>
                              ) : null}
                            </td>
                            <td>{row.textIndividual || "–"}</td>
                            <td>{row.mountingLocation || "–"}</td>
                            <td className="il-mono">{previous}</td>
                            <td className="il-mono">
                              {checked ? <strong>{selection?.number}</strong> : "Unverändert"}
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
        </fieldset>
        <p className="il-field-error app-form-alert" role="alert">
          {missing
            ? "Der Raum ist nicht mehr verfügbar."
            : conflict && !save.isPending
              ? "Der Raum wurde inzwischen geändert. Bitte die markierten Werte vergleichen."
              : invalid
                ? "Die Geräte oder die Raum-Nr. haben sich geändert. Bitte die Auswahl erneut prüfen."
                : save.isError
                  ? (problemOf(save.error)?.message ??
                    "Speichern fehlgeschlagen. Bitte erneut versuchen.")
                  : ""}
        </p>
      </form>
    </DraftFormDialog>
  );
}
