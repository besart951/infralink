import type { paths } from "@infralink/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { ConflictCell } from "./ConflictCell.tsx";

type Device = paths["/mstp-devices/{id}"]["patch"]["responses"][200]["content"]["application/json"];

type Props = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly letter: string;
  readonly device: Pick<Device, "id" | "gaDevice" | "version" | "name"> | undefined;
  readonly onClose: () => void;
};

/** FA-209. Die Bezeichnung ändert die GA-Kennung und damit die Objektnamen nicht. */
export function MstpDialog({ tenantId, controllerId, letter, device, onClose }: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const [initial, setInitial] = useState(device);
  const [name, setName] = useState(device?.name ?? "");
  const stale = device?.version !== initial?.version;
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
              body,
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
  const disabled = save.isPending || stale || !name.trim() || name.trim() === initial?.name;
  return (
    <Dialog
      open
      title={
        initial
          ? "MS/TP-Gerät " + initial.gaDevice + " umbenennen"
          : "MS/TP-Gerät bei " + letter + "AA anlegen"
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Abbrechen
          </Button>
          <Button type="submit" form={form} variant="primary" disabled={disabled}>
            {initial ? "Speichern" : "Anlegen"}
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
        <p className="il-field-error app-form-alert" role="alert">
          {stale
            ? "Die Bezeichnung wurde inzwischen geändert. Bitte den Namen vergleichen."
            : save.isError
              ? (problemOf(save.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen.")
              : ""}
        </p>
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
      </form>
    </Dialog>
  );
}
