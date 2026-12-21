import type { paths } from "@infralink/api-client";
import {
  normalizeNetworkField,
  networkFieldMessage,
  suggestControllerLetter,
} from "@infralink/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChangeEvent, FormEvent } from "react";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { reviewKey } from "../../api/review-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Dialog, Field, Toggle } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";

type Cabinet = paths["/cabinets/{id}"]["get"]["responses"][200]["content"]["application/json"];
type Header = Pick<
  Cabinet["controllers"][number],
  | "id"
  | "letter"
  | "version"
  | "deviceName"
  | "canEditHeader"
  | "description"
  | "location"
  | "vlan"
  | "ipAddress"
  | "subnetMask"
  | "gateway"
  | "deviceInstance"
>;
type Target =
  | { readonly kind: "new"; readonly cabinet: Cabinet }
  | { readonly kind: "edit"; readonly controller: Header };
type Props = { readonly tenantId: string; readonly target: Target; readonly onClose: () => void };

function headerFields(controller?: Header) {
  return {
    description: controller?.description ?? "",
    location: controller?.location ?? "",
    ipAddress: controller?.ipAddress ?? "",
    subnetMask: controller?.subnetMask ?? "",
    gateway: controller?.gateway ?? "",
    vlan: controller?.vlan ?? "",
    deviceInstance: controller === undefined ? "" : String(controller.deviceInstance),
  };
}

/** FA-205–207. Versionsstand und Entwurf bleiben zusammen, auch wenn die Liste live aktualisiert wird. */
export function ControllerDialog({ tenantId, target, onClose }: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const formId = useId();
  const controller = target.kind === "edit" ? target.controller : undefined;
  const cabinet = target.kind === "new" ? target.cabinet : undefined;
  const [initial] = useState(controller);
  const [fields, setFields] = useState(() => headerFields(initial));
  const [plantIds, setPlantIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof typeof fields, string>>>({});
  const stale = controller?.version !== initial?.version;
  const suggested = suggestControllerLetter(cabinet?.controllers.map((c) => c.letter) ?? []);
  const name =
    "Controller " + (controller?.letter ?? (suggested.ok ? suggested.value : "?")) + "AA";
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...fields, vlan: fields.vlan.trim() === "" ? null : fields.vlan.trim() };
      const header = tenantHeader(tenantId);
      if (target.kind === "new") {
        return unwrap(
          await api.POST("/cabinets/{id}/controllers", {
            params: { path: { id: target.cabinet.id }, header },
            body: {
              ...body,
              deviceInstance:
                fields.deviceInstance.trim() === "" ? undefined : Number(fields.deviceInstance),
              plantIds: [...plantIds],
            },
          }),
        );
      }
      return unwrap(
        await api.PATCH("/controllers/{id}", {
          params: { path: { id: target.controller.id }, header },
          body: {
            ...body,
            version: initial?.version ?? target.controller.version,
            deviceInstance: Number(fields.deviceInstance),
          },
        }),
      );
    },
    onSuccess: async (saved) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: structureKey(tenantId) }),
        client.invalidateQueries({ queryKey: reviewKey(tenantId, saved.controller.id) }),
      ]);
      notify(
        `Controller ${saved.controller.letter}AA ${initial ? "gespeichert" : "angelegt"}, Instance ${saved.controller.deviceInstance}` +
          (saved.gatewayOutsideSubnet
            ? ". Hinweis: Gateway liegt ausserhalb des Subnetzes (PR-10)."
            : ""),
        saved.gatewayOutsideSubnet ? "info" : "ok",
      );
      onClose();
    },
    onError: (failure) =>
      setError(problemOf(failure)?.message ?? "Keine Verbindung. Bitte erneut versuchen."),
  });
  if (controller && !controller.canEditHeader) {
    return (
      <Dialog
        open
        title={name + " · Kopfdaten"}
        onClose={onClose}
        footer={<Button onClick={onClose}>Schliessen</Button>}
      >
        <p className="il-field-hint">Diese Kopfdaten sind schreibgeschützt.</p>
        <dl className="app-header-values">
          {[
            ["Gerätename", controller.deviceName],
            ["Device Instance", controller.deviceInstance],
            ["Beschreibung", controller.description],
            ["Standort", controller.location],
            ["IP-Adresse", controller.ipAddress],
            ["Subnetzmaske", controller.subnetMask],
            ["Gateway", controller.gateway],
            ["VLAN", controller.vlan],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value === "" || value === null ? "–" : value}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    );
  }
  function bind(key: keyof typeof fields) {
    return {
      name: key,
      error: fieldErrors[key],
      value: fields[key],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const value = event.target.value;
        setFields((current) => ({ ...current, [key]: value }));
        setFieldErrors((current) => ({ ...current, [key]: undefined }));
        setError(undefined);
      },
    };
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: typeof fieldErrors = {};
    for (const field of ["ipAddress", "subnetMask", "gateway"] as const) {
      if (fields[field].trim() !== "" && !normalizeNetworkField(field, fields[field]).ok) {
        errors[field] = networkFieldMessage(field);
      }
    }
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      const input = event.currentTarget.elements.namedItem(first);
      if (input instanceof HTMLInputElement) {
        input.focus();
      }
      return;
    }
    if (!stale && !save.isPending) {
      save.mutate();
    }
  }
  return (
    <Dialog
      open
      wide
      title={name + (controller ? " · Kopfdaten" : " anlegen")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Abbrechen
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={save.isPending || stale}>
            {controller ? "Speichern" : "Anlegen"}
          </Button>
        </>
      }
    >
      <form id={formId} className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {stale
            ? "Die Kopfdaten wurden inzwischen geändert. Eingaben vergleichen und den Dialog erneut öffnen."
            : (error ?? "")}
        </p>
        {controller?.deviceName ? (
          <span className="app-preview il-mono">{controller.deviceName}</span>
        ) : null}
        <Field
          label="Device Instance"
          hint={
            controller
              ? undefined
              : "Leer lassen für den Vorschlag aus IWS, Buchstabe und Gebäudegruppe."
          }
          inputMode="numeric"
          mono
          required={controller !== undefined}
          {...bind("deviceInstance")}
        />
        <div className="app-form-row">
          <Field label="Beschreibung" maxLength={200} {...bind("description")} />
          <Field label="Standort" maxLength={200} {...bind("location")} />
        </div>
        <div className="app-form-row">
          <Field
            label="IP-Adresse"
            mono
            inputMode="decimal"
            maxLength={15}
            {...bind("ipAddress")}
          />
          <Field
            label="Subnetzmaske"
            mono
            inputMode="decimal"
            maxLength={15}
            {...bind("subnetMask")}
          />
          <Field label="Gateway" mono inputMode="decimal" maxLength={15} {...bind("gateway")} />
          <Field label="VLAN" mono {...bind("vlan")} />
        </div>
        {cabinet && cabinet.plants.length > 0 ? (
          <fieldset className="app-fieldset">
            <legend className="il-panel-label">Gesteuerte Anlagen</legend>
            {cabinet.plants.map((plant) => (
              <label key={plant.id} className="app-toggle-row">
                <Toggle
                  label={`${plant.number} ${plant.name}`}
                  checked={plantIds.has(plant.id)}
                  onChange={(event) => {
                    const updated = new Set(plantIds);
                    if (event.target.checked) {
                      updated.add(plant.id);
                    } else {
                      updated.delete(plant.id);
                    }
                    setPlantIds(updated);
                  }}
                />
                <span className="il-mono">{plant.code}</span> {plant.name}
              </label>
            ))}
          </fieldset>
        ) : null}
      </form>
    </Dialog>
  );
}
