import type { paths } from "@infralink/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { reviewKey } from "../../api/review-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Dialog, Toggle } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";

type Cabinet = paths["/cabinets/{id}"]["get"]["responses"][200]["content"]["application/json"];
type Plant = Pick<Cabinet["plants"][number], "id" | "code" | "name" | "number">;
type Assignment = Pick<
  Cabinet["controllers"][number],
  "id" | "letter" | "canEditStructure" | "version" | "plantIds"
> & {
  readonly plantCounts: ReadonlyArray<{ plantId: string; fieldDevices: number }>;
};
type Props = {
  readonly tenantId: string;
  readonly plants: ReadonlyArray<Plant>;
  readonly controller: Assignment;
};

export function PlantSelection({
  plants,
  selected,
  onChange,
  counts = [],
}: {
  readonly plants: ReadonlyArray<Plant>;
  readonly selected: ReadonlySet<string>;
  readonly onChange: (ids: ReadonlySet<string>) => void;
  readonly counts?: Assignment["plantCounts"];
}) {
  return (
    <fieldset className="app-fieldset">
      <legend className="il-panel-label">Gesteuerte Anlagen</legend>
      {plants.map((plant) => {
        const count = counts.find((row) => row.plantId === plant.id)?.fieldDevices ?? 0;
        const reason =
          count > 0 ? `${count} ${count === 1 ? "Feldgerät" : "Feldgeräte"} · fest zugeordnet` : "";
        return (
          <label key={plant.id} className="app-toggle-row">
            <Toggle
              label={`${plant.number} ${plant.name} ${reason}`.trim()}
              checked={selected.has(plant.id)}
              disabled={count > 0}
              onChange={(event) => {
                const updated = new Set(selected);
                if (event.target.checked) {
                  updated.add(plant.id);
                } else {
                  updated.delete(plant.id);
                }
                onChange(updated);
              }}
            />
            <span className="il-mono">{plant.code}</span> {plant.name}
            {reason ? <span className="il-field-hint">{reason}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

/** FA-208. Der Zähler gilt nur für diese SPS, einschliesslich ihrer MS/TP-Geräte. */
export function ControllerPlants(props: Props) {
  const { controller, plants } = props;
  const [open, setOpen] = useState(false);
  const codes = plants
    .filter((plant) => controller.plantIds.includes(plant.id))
    .map((plant) => plant.code)
    .join(", ");
  if (!controller.canEditStructure || plants.length === 0) {
    return <span className="il-mono">{codes || "–"}</span>;
  }
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`${codes || "Zuordnen"} · Anlagen ${controller.letter}AA bearbeiten`}
        onClick={() => setOpen(true)}
      >
        {codes ? <span className="il-mono">{codes}</span> : "Zuordnen"}
      </Button>
      {open ? <PlantDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PlantDialog({
  tenantId,
  plants,
  controller,
  onClose,
}: Props & { readonly onClose: () => void }) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const [initial, setInitial] = useState(controller);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(initial.plantIds));
  const stale = controller.version !== initial.version;
  const occupied = controller.plantCounts.some(
    (row) => row.fieldDevices > 0 && !selected.has(row.plantId),
  );
  const changed =
    selected.size !== initial.plantIds.length || initial.plantIds.some((id) => !selected.has(id));
  const save = useMutation({
    mutationFn: async () => {
      const response = await api.PUT("/controllers/{id}/plants", {
        params: { header: tenantHeader(tenantId), path: { id: controller.id } },
        body: { version: initial.version, plantIds: [...selected] },
      });
      if (!response.response.ok) {
        unwrap(response);
      }
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: structureKey(tenantId) }),
        client.invalidateQueries({ queryKey: reviewKey(tenantId, controller.id) }),
      ]);
      notify(`Anlagen von ${controller.letter}AA gespeichert`, "ok");
      onClose();
    },
    onError: () => client.invalidateQueries({ queryKey: structureKey(tenantId) }),
  });
  const disabled = save.isPending || stale || occupied || !changed;
  const changes = plants.flatMap((plant) => {
    const assigned = controller.plantIds.includes(plant.id);
    return assigned === initial.plantIds.includes(plant.id)
      ? []
      : [plant.code + (assigned ? " zugeordnet" : " gelöst")];
  });
  function reconcile() {
    // FA-708: Nur die eigenen Änderungen auf die aktuelle Liste anwenden.
    const merged = new Set(controller.plantIds);
    for (const plant of plants) {
      if (selected.has(plant.id)) {
        if (!initial.plantIds.includes(plant.id)) {
          merged.add(plant.id);
        }
      } else if (
        initial.plantIds.includes(plant.id) &&
        !controller.plantCounts.some((row) => row.plantId === plant.id && row.fieldDevices > 0)
      ) {
        merged.delete(plant.id);
      }
    }
    setSelected(merged);
    setInitial(controller);
    save.reset();
  }
  return (
    <Dialog
      open
      title={`Anlagen · ${controller.letter}AA`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Abbrechen
          </Button>
          <Button form={form} type="submit" variant="primary" disabled={disabled}>
            Speichern
          </Button>
        </>
      }
    >
      <form
        className="app-form"
        id={form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) {
            save.mutate();
          }
        }}
      >
        <p className="il-field-error app-form-alert" role="alert">
          {stale || occupied
            ? "Die SPS wurde inzwischen geändert. " +
              (changes.length ? changes.join(", ") + ". " : "") +
              (occupied
                ? "Belegte Anlagen bleiben zugeordnet."
                : "Ihre Auswahl bleibt beim Abgleich erhalten.")
            : save.isError
              ? (problemOf(save.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen.")
              : ""}
        </p>
        {stale || occupied ? <Button onClick={reconcile}>Auswahl abgleichen</Button> : null}
        <PlantSelection
          plants={plants}
          selected={selected}
          onChange={setSelected}
          counts={controller.plantCounts}
        />
      </form>
    </Dialog>
  );
}
