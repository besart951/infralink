import type { paths } from "@infralink/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { structureKey } from "../api/structure-queries.ts";
import { Button, Dialog, Field, Tag } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";

type Plant = paths["/plants/{id}"]["patch"]["responses"][200]["content"]["application/json"];
type Props = {
  readonly tenantId: string;
  readonly plant: Omit<Plant, "code" | "controlCabinetId" | "numberStatus"> & {
    readonly number: string;
  };
  readonly canEdit: boolean;
  readonly onClose: () => void;
};

/** FA-202. Nummer und Zuordnungen bleiben in den eigenen Arbeitsabläufen (FA-204, FA-208). */
export function PlantDetailsDialog({ tenantId, plant, canEdit, onClose }: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const note = useId();
  const [initial, setInitial] = useState(plant);
  const [name, setName] = useState(plant.name);
  const [room, setRoom] = useState(plant.roomNumber ?? "");
  const [remark, setRemark] = useState(plant.remark ?? "");
  const stale = initial.version !== plant.version;
  const editable = canEdit && !initial.fromPlantDatabase;
  const save = useMutation({
    mutationFn: async () => {
      const note = { version: initial.version, remark: remark.trim() || null };
      return unwrap(
        await api.PATCH("/plants/{id}", {
          params: { path: { id: initial.id }, header: tenantHeader(tenantId) },
          body: editable ? { ...note, name: name.trim(), roomNumber: room.trim() || null } : note,
        }),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Anlage ${initial.number} gespeichert`, "ok");
      onClose();
    },
    onError: () => client.invalidateQueries({ queryKey: structureKey(tenantId) }),
  });
  const changed =
    (remark.trim() || null) !== initial.remark ||
    (editable && (name.trim() !== initial.name || (room.trim() || null) !== initial.roomNumber));
  const disabled = !canEdit || save.isPending || stale || !changed || (editable && !name.trim());
  return (
    <Dialog
      open
      title={`Anlage ${plant.number}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            {canEdit ? "Abbrechen" : "Fertig"}
          </Button>
          {canEdit ? (
            <Button type="submit" form={form} variant="primary" disabled={disabled}>
              Speichern
            </Button>
          ) : null}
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
        <div className="app-actions app-room-actions">
          <Tag>{plant.fromPlantDatabase ? "Anlagedatenbank" : "InfraLink"}</Tag>
          {plant.fromPlantDatabase ? (
            <span className="il-field-hint">Bezeichnung und Anlagenraum werden dort gepflegt.</span>
          ) : null}
        </div>
        {editable ? (
          <>
            <Field
              label="Bezeichnung"
              required
              value={name}
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              label="Anlagenraum"
              mono
              value={room}
              maxLength={500}
              onChange={(event) => setRoom(event.target.value)}
            />
          </>
        ) : null}
        <dl className="app-plant-data">
          {!editable ? (
            <>
              <div>
                <dt>Bezeichnung</dt>
                <dd>{plant.name || "–"}</dd>
              </div>
              <div>
                <dt>Anlagenraum</dt>
                <dd className="il-mono">{plant.roomNumber ?? "–"}</dd>
              </div>
            </>
          ) : null}
          {plant.fromPlantDatabase ? (
            <div>
              <dt>Importbemerkung</dt>
              <dd>{plant.importRemark ?? "–"}</dd>
            </div>
          ) : null}
          {plant.importIssue ? (
            <div>
              <dt>Importhinweis</dt>
              <dd>{plant.importIssue}</dd>
            </div>
          ) : null}
          {!canEdit ? (
            <div>
              <dt>Lokale Notiz</dt>
              <dd>{plant.remark ?? "–"}</dd>
            </div>
          ) : null}
        </dl>
        {canEdit ? (
          <div className="il-field">
            <label htmlFor={note}>Lokale Notiz</label>
            <textarea
              id={note}
              className="il-input"
              rows={3}
              maxLength={500}
              value={remark}
              onChange={(event) => setRemark(event.target.value)}
              aria-describedby={note + "-hint"}
            />
            <span id={note + "-hint"} className="il-field-hint">
              Bleibt beim nächsten Import in InfraLink erhalten.
            </span>
          </div>
        ) : null}
        <p className="il-field-error app-form-alert" role="alert">
          {canEdit && stale
            ? "Die Anlage wurde inzwischen geändert. Ihr Entwurf ist noch sichtbar."
            : save.isError
              ? (problemOf(save.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen.")
              : ""}
        </p>
        {canEdit && stale ? (
          <div className="app-preview">
            <p>Aktuell gespeicherte Notiz · {plant.remark ?? "leer"}</p>
            <Button
              onClick={() => {
                setInitial(plant);
                setRemark(plant.remark ?? "");
                setName(plant.name);
                setRoom(plant.roomNumber ?? "");
                save.reset();
              }}
            >
              Entwurf verwerfen und neu laden
            </Button>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
