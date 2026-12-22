import type { paths } from "@infralink/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { structureNameWarning } from "@infralink/domain";
import { useId } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { structureKey } from "../api/structure-queries.ts";
import { Button, Field, Tag } from "../design-system/index.ts";
import type { FormState } from "../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../drafts/DraftFormDialog.tsx";
import { useListDraft } from "../drafts/use-list-draft.ts";
import { StructureDraftField } from "./StructureDraftField.tsx";
import { useNotify } from "../feedback/toaster.tsx";

type Plant = paths["/plants/{id}"]["patch"]["responses"][200]["content"]["application/json"];
type Props = {
  readonly tenantId: string;
  readonly plant: Omit<Plant, "code" | "controlCabinetId" | "numberStatus"> & {
    readonly number: string;
  };
  readonly canEdit: boolean;
  readonly onStateChange?: ((state: FormState) => void) | undefined;
  readonly onClose: () => void;
};

/** FA-202. Nummer und Zuordnungen bleiben in den eigenen Arbeitsabläufen (FA-204, FA-208). */
export function PlantDetailsDialog({ tenantId, plant, canEdit, onStateChange, onClose }: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const note = useId();
  const { id, version } = plant;
  const row = {
    id,
    version,
    name: plant.name,
    roomNumber: plant.roomNumber ?? "",
    remark: plant.remark ?? "",
  };
  const draft = useListDraft<"name" | "roomNumber" | "remark">();
  const name = draft.value(id, row, "name");
  const room = draft.value(id, row, "roomNumber");
  const remark = draft.value(id, row, "remark");
  const editable = canEdit && !plant.fromPlantDatabase;
  const protectedDraft =
    plant.fromPlantDatabase && (draft.isDirty(id, "name") || draft.isDirty(id, "roomNumber"));
  const conflict =
    draft.isConflict(id, row, "remark") ||
    (editable && (draft.isConflict(id, row, "name") || draft.isConflict(id, row, "roomNumber")));
  const save = useMutation({
    mutationFn: async () => {
      const note = { version, remark: remark.trim() || null };
      return unwrap(
        await api.PATCH("/plants/{id}", {
          params: { path: { id }, header: tenantHeader(tenantId) },
          body: editable ? { ...note, name: name.trim(), roomNumber: room.trim() || null } : note,
        }),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Anlage ${plant.number} gespeichert`, "ok");
      onClose();
    },
    onError: () => client.invalidateQueries({ queryKey: structureKey(tenantId) }),
  });
  const changed =
    (remark.trim() || null) !== plant.remark ||
    (editable && (name.trim() !== plant.name || (room.trim() || null) !== plant.roomNumber));
  const disabled =
    !canEdit ||
    save.isPending ||
    conflict ||
    protectedDraft ||
    !changed ||
    (editable && !name.trim());
  const fieldProps = { draft, row, saving: save.isPending, onResolved: save.reset };
  return (
    <DraftFormDialog
      dirty={draft.dirtyCount > 0}
      saving={save.isPending}
      onStateChange={onStateChange}
      title={`Anlage ${plant.number}`}
      onClose={onClose}
      submit={
        canEdit ? (
          <Button type="submit" form={form} variant="primary" disabled={disabled}>
            Speichern
          </Button>
        ) : null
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
          <div className="app-actions app-room-actions">
            <Tag>{plant.fromPlantDatabase ? "Anlagedatenbank" : "InfraLink"}</Tag>
            {plant.fromPlantDatabase ? (
              <span className="il-field-hint">
                Bezeichnung und Anlagenstandort werden dort gepflegt.
              </span>
            ) : null}
          </div>
          {editable ? (
            <>
              <StructureDraftField {...fieldProps} field="name" label="Bezeichnung">
                <Field
                  label="Bezeichnung"
                  hint={structureNameWarning(name)}
                  required
                  value={name}
                  maxLength={40}
                  onChange={(event) => draft.set(id, row, "name", event.target.value)}
                />
              </StructureDraftField>
              <StructureDraftField {...fieldProps} field="roomNumber" label="Anlagenstandort">
                <Field
                  label="Anlagenstandort"
                  mono
                  value={room}
                  maxLength={500}
                  onChange={(event) => draft.set(id, row, "roomNumber", event.target.value)}
                />
              </StructureDraftField>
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
                  <dt>Anlagenstandort</dt>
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
          {protectedDraft && canEdit ? (
            <div className="app-preview">
              <p>
                Die Anlagedatenbank ist jetzt für diese Anlage führend. Ihr bisheriger Entwurf
                bleibt zum Vergleich sichtbar.
              </p>
              {draft.isDirty(id, "name") ? <p>Bezeichnung · {name || "leer"}</p> : null}
              {draft.isDirty(id, "roomNumber") ? <p>Anlagenstandort · {room || "leer"}</p> : null}
              <Button
                onClick={() => {
                  draft.takeTheirs(id, "name");
                  draft.takeTheirs(id, "roomNumber");
                  save.reset();
                }}
              >
                Stammdaten aus Excel übernehmen
              </Button>
            </div>
          ) : null}
          {canEdit ? (
            <StructureDraftField {...fieldProps} field="remark" label="Lokale Notiz">
              <div className="il-field">
                <label htmlFor={note}>Lokale Notiz</label>
                <textarea
                  id={note}
                  className="il-input"
                  rows={3}
                  maxLength={500}
                  value={remark}
                  onChange={(event) => draft.set(id, row, "remark", event.target.value)}
                  aria-describedby={note + "-hint"}
                />
                <span id={note + "-hint"} className="il-field-hint">
                  Bleibt beim nächsten Import in InfraLink erhalten.
                </span>
              </div>
            </StructureDraftField>
          ) : null}
        </fieldset>
        <p className="il-field-error app-form-alert" role="alert">
          {canEdit && !save.isPending && conflict
            ? "Die Anlage wurde inzwischen geändert. Bitte die markierten Werte vergleichen."
            : save.isError
              ? (problemOf(save.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen.")
              : ""}
        </p>
      </form>
    </DraftFormDialog>
  );
}
