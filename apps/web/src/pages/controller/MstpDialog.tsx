import type { paths } from "@infralink/api-client";
import { controllerGaDevice, suggestMstpDevice } from "@infralink/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Field } from "../../design-system/index.ts";
import type { FormState } from "../../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../../drafts/DraftFormDialog.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import { ConflictCell } from "./ConflictCell.tsx";

type Device = paths["/mstp-devices/{id}"]["patch"]["responses"][200]["content"]["application/json"];

type Props = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly letter: string;
  readonly usedLetters: ReadonlyArray<string>;
  readonly device: Pick<Device, "id" | "gaDevice" | "version" | "name"> | undefined;
  readonly onStateChange?: ((state: FormState) => void) | undefined;
  readonly onClose: () => void;
};

/** FA-209. Die Bezeichnung ändert die GA-Kennung und damit die Objektnamen nicht. */
export function MstpDialog({
  tenantId,
  controllerId,
  letter,
  usedLetters,
  device,
  onStateChange,
  onClose,
}: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const [initial, setInitial] = useState(device);
  const [name, setName] = useState(device?.name ?? "");
  const stale = device?.version !== initial?.version;
  const next = suggestMstpDevice(letter, usedLetters);
  const [preview, setPreview] = useState(next?.gaDevice);
  const exhausted = !initial && !next;
  const changed = !initial && next !== null && preview !== next.gaDevice;
  const save = useMutation({
    mutationFn: async () => {
      const header = tenantHeader(tenantId);
      const body = { name: name.trim() };
      return initial
        ? unwrap(
            await api.PATCH("/mstp-devices/{id}", {
              params: { path: { id: initial.id }, header },
              body: { ...body, version: initial.version },
            }),
          )
        : unwrap(
            await api.POST("/controllers/{id}/mstp-devices", {
              params: { path: { id: controllerId }, header },
              body: { ...body, expectedGaDevice: preview },
            }),
          );
    },
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`MS/TP-Gerät ${saved.gaDevice} ${initial ? "gespeichert" : "angelegt"}`, "ok");
      onClose();
    },
    onError: () => client.invalidateQueries({ queryKey: structureKey(tenantId) }),
  });
  const disabled =
    save.isPending ||
    stale ||
    changed ||
    exhausted ||
    !name.trim() ||
    name.trim() === initial?.name;
  return (
    <DraftFormDialog
      dirty={name !== (initial?.name ?? "")}
      saving={save.isPending}
      onStateChange={onStateChange}
      title={
        initial
          ? "MS/TP-Gerät " + initial.gaDevice + " umbenennen"
          : "MS/TP-Gerät bei " + controllerGaDevice(letter) + " anlegen"
      }
      onClose={onClose}
      submit={
        <Button type="submit" form={form} variant="primary" disabled={disabled}>
          {initial ? "Speichern" : "Anlegen"}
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
        <fieldset className="app-fieldset app-form" disabled={save.isPending}>
          <p className="il-field-error app-form-alert" role="alert">
            {exhausted
              ? "Alle Busbuchstaben B bis Z dieser SPS sind belegt."
              : changed
                ? `Die GA-Kennung ${preview} ist inzwischen belegt. Bitte den neuen Vorschlag prüfen.`
                : stale
                  ? "Die Bezeichnung wurde inzwischen geändert. Bitte den Namen vergleichen."
                  : save.isError
                    ? (problemOf(save.error)?.message ??
                      "Speichern fehlgeschlagen. Bitte erneut versuchen.")
                    : ""}
          </p>
          {!initial && next ? (
            <div className="app-preview">
              <p>
                GA-Kennung <strong className="il-mono">{next.gaDevice}</strong> · Geräteart A
              </p>
              {changed ? (
                <Button
                  onClick={() => {
                    setPreview(next.gaDevice);
                    save.reset();
                  }}
                >
                  {next.gaDevice} übernehmen
                </Button>
              ) : null}
            </div>
          ) : null}
          {stale && device ? (
            <ConflictCell
              label="Bezeichnung"
              mine={name}
              theirs={device.name}
              onKeepMine={() => setInitial(device)}
              onTakeTheirs={() => {
                setInitial(device);
                setName(device.name);
              }}
              onResolved={() => {
                save.reset();
                document.getElementById(form)?.querySelector("input")?.focus();
              }}
            />
          ) : null}
          {exhausted && !name ? null : (
            <Field
              required
              maxLength={120}
              label="Bezeichnung"
              value={name}
              onChange={(event) => setName(event.target.value)}
              hint={
                initial
                  ? "GA-Kennung und Objektnamen bleiben unverändert."
                  : "Der zweite Buchstabe der GA-Kennung wird automatisch vergeben."
              }
            />
          )}
        </fieldset>
      </form>
    </DraftFormDialog>
  );
}
