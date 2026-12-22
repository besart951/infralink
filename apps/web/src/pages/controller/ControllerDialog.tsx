import type { paths } from "@infralink/api-client";
import {
  controllerGaDevice,
  normalizeNetworkField,
  normalizeVlan,
  networkFieldMessage,
  isBpatPlaceholder,
  isValidDeviceInstance,
} from "@infralink/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChangeEvent, FormEvent } from "react";
import { useId, useRef, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { reviewKey } from "../../api/review-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";
import { useListDraft } from "../../drafts/use-list-draft.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { ConflictCell } from "./ConflictCell.tsx";
import { PlantSelection } from "./ControllerPlants.tsx";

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
  | {
      readonly kind: "new";
      readonly cabinet: Pick<Cabinet, "id" | "plants" | "canEdit" | "controllerSuggestion">;
    }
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

const editableFields = [
  ["deviceInstance", "Device Instance"],
  ["description", "Beschreibung"],
  ["location", "SPS-Einbauort"],
  ["ipAddress", "IP-Adresse"],
  ["subnetMask", "Subnetzmaske"],
  ["gateway", "Gateway"],
  ["vlan", "VLAN"],
] as const;

/** FA-205–207, FA-708. Fremde Änderungen an unberührten Feldern bleiben beim Speichern erhalten. */
export function ControllerDialog({ tenantId, target, onClose }: Props) {
  const client = useQueryClient();
  const notify = useNotify();
  const formId = useId();
  const controller = target.kind === "edit" ? target.controller : undefined;
  const cabinet = target.kind === "new" ? target.cabinet : undefined;
  const formRef = useRef<HTMLFormElement>(null);
  const id = controller?.id ?? "new";
  const draft = useListDraft<keyof ReturnType<typeof headerFields>>();
  const current = { ...headerFields(controller), version: controller?.version ?? 0 };
  const fields = headerFields(controller);
  for (const [key] of editableFields) {
    fields[key] = draft.value(id, current, key);
  }
  const conflicts = editableFields.filter(
    ([key]) => fields[key] !== current[key] && draft.isConflict(id, current, key),
  );
  function focusField(key: string) {
    formRef.current?.querySelector<HTMLInputElement>(`input[name="${key}"]`)?.focus();
  }
  const [plantIds, setPlantIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof typeof fields, string>>>({});
  const suggestion = cabinet?.controllerSuggestion;
  const [opened, setOpened] = useState(suggestion);
  const stale =
    conflicts.length > 0 ||
    opened?.letter !== suggestion?.letter ||
    opened?.deviceName !== suggestion?.deviceName;
  const ga = controllerGaDevice(controller?.letter ?? suggestion?.letter ?? "");
  const name = ga ? "Controller " + ga : "Neuer Controller";
  const deviceName = controller?.deviceName ?? suggestion?.deviceName;
  const proposed = suggestion?.deviceInstance ?? undefined;
  const instanceText = fields.deviceInstance.trim();
  const instance = instanceText === "" ? proposed : Number(instanceText);
  const taken = suggestion?.instanceTaken && instance === proposed;
  const instanceIssue = taken
    ? `Vorschlag ${proposed} ist bereits vergeben (PR-09). Eine freie Nummer eingeben.`
    : instanceText !== "" &&
        (!/^\d+$/.test(instanceText) || !isValidDeviceInstance(Number(instanceText)))
      ? "Eine ganze Zahl von 0 bis 4'194'302 eingeben."
      : undefined;
  const unavailable = Boolean(cabinet && (!cabinet.canEdit || !suggestion));
  const placeholderHint = "Platzhalter aus B5. Für Phase 5 den tatsächlichen Wert eintragen.";
  const hint = controller
    ? undefined
    : proposed === undefined
      ? deviceName
        ? "Der IWS-Code ergibt keinen gültigen Vorschlag. Nummer manuell eingeben."
        : "Ohne IWS-Code ist kein Vorschlag möglich. Nummer manuell eingeben."
      : taken
        ? undefined
        : suggestion?.instanceTaken
          ? "Manuelle Eingabe anstelle des belegten Vorschlags " + proposed + "."
          : "Vorschlag aus IWS, Controller und Gebäudegruppe. Leer lassen für " + proposed + ".";
  const save = useMutation({
    mutationFn: async (vlan: string | null) => {
      const body = { ...fields, vlan };
      const header = tenantHeader(tenantId);
      if (target.kind === "new") {
        return unwrap(
          await api.POST("/cabinets/{id}/controllers", {
            params: { path: { id: target.cabinet.id }, header },
            body: {
              ...body,
              expected: opened
                ? { letter: opened.letter, deviceName: opened.deviceName }
                : undefined,
              deviceInstance: instanceText === "" ? undefined : Number(instanceText),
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
            version: target.controller.version,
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
        `Controller ${controllerGaDevice(saved.controller.letter)} ${controller ? "gespeichert" : "angelegt"}, Instance ${saved.controller.deviceInstance}` +
          (saved.gatewayOutsideSubnet
            ? ". Hinweis: Gateway liegt ausserhalb des Subnetzes (PR-10)."
            : ""),
        saved.gatewayOutsideSubnet ? "info" : "ok",
      );
      onClose();
    },
    onError: (failure) => {
      const problem = problemOf(failure);
      if (problem?.code === "PR-09") {
        setFieldErrors({ deviceInstance: problem.message });
        focusField("deviceInstance");
      }
      if (
        problem?.code === "PR-09" ||
        problem?.code === "PR-01" ||
        problem?.code === "VERSION_CONFLICT"
      ) {
        void client.invalidateQueries({ queryKey: structureKey(tenantId) });
      }
      setError(problem?.message ?? "Keine Verbindung. Bitte erneut versuchen.");
    },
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
            ["SPS-Einbauort", controller.location],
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
        draft.set(id, current, key, value);
        setFieldErrors((current) => ({ ...current, [key]: undefined }));
        setError(undefined);
      },
    };
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: typeof fieldErrors = {};
    if (instanceIssue || instance === undefined) {
      errors.deviceInstance = instanceIssue ?? "Device Instance eingeben.";
    }
    for (const field of ["ipAddress", "subnetMask", "gateway"] as const) {
      if (fields[field].trim() !== "" && !normalizeNetworkField(field, fields[field]).ok) {
        errors[field] = networkFieldMessage(field);
      }
    }
    const vlan = normalizeVlan(fields.vlan, controller?.vlan);
    if (!vlan.ok) {
      errors.vlan = "Ganze Zahl von 1 bis 4094 eingeben.";
    }
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      focusField(first);
      return;
    }
    if (vlan.ok && !stale && !unavailable && !save.isPending) {
      save.mutate(vlan.value);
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
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={save.isPending || stale || unavailable || taken}
          >
            {controller ? "Speichern" : "Anlegen"}
          </Button>
        </>
      }
    >
      <form id={formId} ref={formRef} className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {unavailable
            ? "Es kann kein weiterer Controller angelegt werden."
            : stale
              ? controller
                ? "Kopfdaten wurden parallel geändert. Bitte pro Feld entscheiden."
                : "Der Vorschlag wurde inzwischen geändert. Bitte die neue Kennung prüfen."
              : (error ?? "")}
        </p>
        {stale && !unavailable && cabinet ? (
          <Button
            onClick={() => {
              setOpened(suggestion);
              setError(undefined);
            }}
          >
            Neuen Vorschlag bestätigen
          </Button>
        ) : null}
        {conflicts.map(([key, label]) => (
          <div className="app-field-conflict" key={key}>
            <strong>{label}</strong>
            <ConflictCell
              label={label}
              mine={fields[key]}
              theirs={current[key]}
              onKeepMine={() => draft.keepMine(id, current, key)}
              onTakeTheirs={() => draft.takeTheirs(id, key)}
              onResolved={() => {
                setFieldErrors((prior) => ({ ...prior, [key]: undefined }));
                setError(undefined);
                focusField(key);
              }}
            />
          </div>
        ))}
        {deviceName ? (
          <div>
            <span className="il-td-meta">Device Name</span>{" "}
            <span className="il-mono">{deviceName}</span>
          </div>
        ) : null}
        <Field
          label="Device Instance"
          hint={hint}
          placeholder={proposed?.toString()}
          inputMode="numeric"
          mono
          required={controller !== undefined || proposed === undefined}
          {...bind("deviceInstance")}
          error={instanceIssue ?? fieldErrors.deviceInstance}
        />
        <div className="app-form-row">
          <Field
            label="Beschreibung"
            hint={isBpatPlaceholder(fields.description) ? placeholderHint : undefined}
            maxLength={200}
            {...bind("description")}
          />
          <Field
            label="SPS-Einbauort"
            mono
            hint={
              isBpatPlaceholder(fields.location)
                ? placeholderHint
                : "Device Location in C7, z. B. B15 1-125 (IWS und Raum)."
            }
            maxLength={200}
            {...bind("location")}
          />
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
          <Field
            label="VLAN"
            mono
            inputMode="numeric"
            hint={fieldErrors.vlan ? undefined : "Optional, 1 bis 4094"}
            {...bind("vlan")}
          />
        </div>
        {cabinet && cabinet.plants.length > 0 ? (
          <PlantSelection plants={cabinet.plants} selected={plantIds} onChange={setPlantIds} />
        ) : null}
      </form>
    </Dialog>
  );
}
