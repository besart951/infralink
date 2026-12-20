import type { paths } from "@infralink/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormState } from "./DeviceFormDialog.tsx";
import { DeviceFormDialog } from "./DeviceFormDialog.tsx";
import type { FormEvent } from "react";
import { useDeferredValue, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { deviceOptionsQuery, devicesKey } from "../../api/device-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Field, Flag, Tag, Toggle, TypeBadge } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";

type Props = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly onStateChange: (state: FormState) => void;
  readonly onClose: () => void;
  readonly onCreated: (id: string) => void;
  /** Platzhalterwerte sind Ausführungsdaten (Pflichtenheft 2.3); ohne dieses Recht bleiben «???» offen. */
  readonly canFillPlaceholders: boolean;
};

const NONE = "";

/** Bisherige Auswahl für die nächste Stufe (FA-501). */
type Selection = { plantId?: string; systemPart?: string; apparatus?: string };

type CreateBody =
  paths["/controllers/{id}/field-devices"]["post"]["requestBody"]["content"]["application/json"];

function placeholderKey(address: string, field: string): string {
  return `${address}.${field}`;
}

/**
 * Feldgerät aus Vorlage anlegen (FA-501 bis FA-503). Jede Stufe zeigt nur, was die vorige erlaubt: Anlage →
 * Anlageteil bzw. Raum → Apparat → Vorlage. Die Vorschau zeigt Name und Objekte, bevor gespeichert wird.
 */
export function CreateDeviceDialog({
  tenantId,
  controllerId,
  onClose,
  onCreated,
  onStateChange,
  canFillPlaceholders,
}: Props) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);
  const notify = useNotify();
  const [plantId, setPlantId] = useState(NONE);
  const [systemPart, setSystemPart] = useState(NONE);
  const [apparatus, setApparatus] = useState(NONE);
  const [templatePattern, setTemplatePattern] = useState(NONE);
  const [textIndividual, setTextIndividual] = useState<string>();
  const [position, setPosition] = useState(NONE);
  const [optionals, setOptionals] = useState<ReadonlySet<string>>(new Set());
  const [placeholders, setPlaceholders] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<string>();

  const selection: Selection = {};
  if (plantId !== NONE) {
    selection.plantId = plantId;
  }
  if (systemPart !== NONE) {
    selection.systemPart = systemPart;
  }
  if (apparatus !== NONE) {
    selection.apparatus = apparatus;
  }
  const options = useQuery(deviceOptionsQuery(tenantId, controllerId, selection));
  const data = options.data;
  const room = data?.rooms.find((entry) => entry.code === systemPart);
  // Auswahl als «catalog:Muster» oder «project:ID»: Katalogvorlage oder Variante des Projekts (FA-410).
  const firstTemplate = data?.templates[0];
  const firstVariant = data?.projectTemplates[0];
  const selected =
    templatePattern !== NONE
      ? templatePattern
      : firstTemplate !== undefined
        ? `catalog:${firstTemplate.pattern}`
        : firstVariant === undefined
          ? undefined
          : `project:${firstVariant.id}`;
  const projectTemplate = data?.projectTemplates.find(
    (entry) => `project:${entry.id}` === selected,
  );
  const template =
    projectTemplate?.pattern ??
    (selected?.startsWith("catalog:") === true ? selected.slice("catalog:".length) : undefined);
  const text = textIndividual ?? room?.roomNumber ?? "";
  const ready =
    plantId !== NONE && systemPart !== NONE && apparatus !== NONE && template !== undefined;

  const placeholderValues: Record<
    string,
    { alarmDefinition?: Array<string>; remark?: Array<string> }
  > = {};
  for (const [key, value] of placeholders) {
    const [address, field] = key.split(".");
    if (address === undefined || (field !== "alarmDefinition" && field !== "remark")) {
      continue;
    }
    placeholderValues[address] = {
      ...placeholderValues[address],
      [field]: value.split(";").map((part) => part.trim()),
    };
  }
  const body: CreateBody = {
    plantId,
    systemPart,
    apparatus,
    templatePattern: template ?? "",
    projectTemplateId: projectTemplate?.id ?? null,
    textIndividual: text === "" ? null : text,
    enabledOptionals: [...optionals],
    placeholderValues,
  };
  if (position.trim() !== "") {
    body.position = Number(position);
  }
  const deferredBody = useDeferredValue(body);
  const preview = useQuery({
    queryKey: [...devicesKey(tenantId, controllerId), "preview", deferredBody],
    queryFn: async () =>
      unwrap(
        await api.POST("/controllers/{id}/field-devices/preview", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body: deferredBody,
        }),
      ),
    // Die verzögerte Auswahl kann noch eine frühere Stufe sein: erst mit vollständiger Auswahl anfragen.
    enabled:
      ready &&
      deferredBody.plantId !== NONE &&
      deferredBody.systemPart !== NONE &&
      deferredBody.apparatus !== NONE &&
      deferredBody.templatePattern !== NONE,
    retry: false,
    placeholderData: keepPreviousData,
  });

  const create = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(queryClient, session.data);
      return unwrap(
        await api.POST("/controllers/{id}/field-devices", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body,
        }),
      );
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`${preview.data?.fieldDeviceName ?? "Feldgerät"} angelegt`, "ok");
      onCreated(created.id);
      onClose();
    },
    onError: (failure) =>
      setError(problemOf(failure)?.message ?? "Keine Verbindung. Bitte erneut versuchen."),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }

  const roomPart = data?.systemParts.some((part) => part.code === "R01") === true;
  const zonePart = data?.systemParts.some((part) => part.code === "Z01") === true;
  const systemPartOptions = [
    { value: NONE, label: "Bitte wählen" },
    ...(data?.systemParts ?? [])
      .filter((part) => part.code !== "R01" && part.code !== "Z01")
      .map((part) => ({ value: part.code, label: `${part.code} ${part.name}` })),
    ...(data?.rooms ?? [])
      .filter((entry) => (entry.code.startsWith("R") ? roomPart : zonePart))
      .map((entry) => ({
        value: entry.code,
        label: `${entry.code} ${entry.name} ${entry.roomNumber}`,
      })),
  ];
  const previewError = preview.isError ? problemOf(preview.error)?.message : undefined;

  return (
    <DeviceFormDialog
      onStateChange={onStateChange}
      dirty={
        plantId !== NONE ||
        position !== NONE ||
        textIndividual !== undefined ||
        optionals.size > 0 ||
        placeholders.size > 0
      }
      saving={create.isPending}
      wide
      title="Feldgerät anlegen"
      onClose={onClose}
      submit={
        <Button
          type="submit"
          form="device-form"
          variant="primary"
          disabled={!ready || create.isPending || preview.isError}
        >
          Anlegen
        </Button>
      }
    >
      <form inert={create.isPending} id="device-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        {data === undefined ? null : (
          <p className="il-td-meta">Katalog {data.catalogVersion.label}</p>
        )}
        <Field
          label="Anlage"
          value={plantId}
          options={[
            { value: NONE, label: "Bitte wählen" },
            ...(data?.plants ?? []).map((plant) => ({
              value: plant.id,
              label: `${plant.code} ${plant.name}`,
            })),
          ]}
          onChange={(event) => {
            setPlantId(event.target.value);
            setSystemPart(NONE);
            setApparatus(NONE);
            setTemplatePattern(NONE);
          }}
        />
        {plantId === NONE ? null : (
          <Field
            label="Anlageteil bzw. Raum/Zone"
            hint="Nur Anlageteile, die B4 für diese Anlage erlaubt (FA-501)."
            value={systemPart}
            options={systemPartOptions}
            onChange={(event) => {
              setSystemPart(event.target.value);
              setApparatus(NONE);
              setTemplatePattern(NONE);
              setTextIndividual(undefined);
            }}
          />
        )}
        {systemPart === NONE ? null : (
          <Field
            label="Apparat"
            value={apparatus}
            options={[
              { value: NONE, label: "Bitte wählen" },
              ...(data?.apparatus ?? []).map((entry) => ({
                value: entry.code,
                label: `${entry.code} ${entry.name}`,
              })),
            ]}
            onChange={(event) => {
              setApparatus(event.target.value);
              setTemplatePattern(NONE);
            }}
          />
        )}
        {apparatus === NONE || data === undefined ? null : data.templates.length === 0 &&
          data.projectTemplates.length === 0 ? (
          <p className="il-field-error">Keine Vorlage für diese Kombination im Katalog.</p>
        ) : (
          <>
            <Field
              label="Vorlage"
              value={selected ?? NONE}
              hint={
                projectTemplate === undefined
                  ? undefined
                  : "Projektvorlage: gilt nur in diesem Projekt (FA-412)."
              }
              options={[
                ...data.templates.map((entry) => ({
                  value: `catalog:${entry.pattern}`,
                  label: `${entry.pattern} ${entry.title} (${entry.objectCount} + ${entry.optionalCount} opt.)`,
                })),
                ...data.projectTemplates.map((entry) => ({
                  value: `project:${entry.id}`,
                  label: `${entry.label} ${entry.title} (${entry.objectCount} + ${entry.optionalCount} opt.)`,
                })),
              ]}
              onChange={(event) => setTemplatePattern(event.target.value)}
            />
            <div className="app-form-row">
              <Field
                label="Position"
                mono
                inputMode="numeric"
                hint={
                  data.position === null
                    ? "Keine Position mehr frei."
                    : `Vorschlag ${data.position}`
                }
                placeholder={data.position === null ? "" : String(data.position)}
                value={position}
                onChange={(event) => setPosition(event.target.value)}
              />
              <Field
                label="Text individuell"
                hint={room === undefined ? undefined : "Raum-Nr. des Raums (FA-505)"}
                value={text}
                onChange={(event) => setTextIndividual(event.target.value)}
              />
            </div>
          </>
        )}
        {ready && preview.data !== undefined ? (
          <section className="app-preview" aria-label="Vorschau" aria-busy={preview.isFetching}>
            <p>
              <Tag>{preview.data.fieldDeviceName}</Tag>{" "}
              {preview.data.b4 === "pending" ? (
                <Flag kind="alarm">wartet auf B4-Freigabe</Flag>
              ) : null}
              {preview.data.b4 === "retiring" ? (
                <Flag kind="alarm">Kombination läuft aus</Flag>
              ) : null}
            </p>
            {preview.data.optionals.length === 0 ? null : (
              <fieldset className="app-fieldset">
                <legend className="il-panel-label">Optionale Objekte</legend>
                {preview.data.optionals.map((optional) => (
                  <label key={optional.address} className="app-toggle-row">
                    <Toggle
                      label={`${optional.address} ${optional.textFix}`}
                      checked={optionals.has(optional.address)}
                      onChange={(event) => {
                        const updated = new Set(optionals);
                        if (event.target.checked) {
                          updated.add(optional.address);
                        } else {
                          updated.delete(optional.address);
                        }
                        setOptionals(updated);
                      }}
                    />
                    <span className="il-mono">{optional.address}</span> {optional.textFix}{" "}
                    <span className="il-td-meta">{optional.group ?? ""}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {(canFillPlaceholders ? preview.data.openPlaceholders : []).map((open) => {
              const key = placeholderKey(open.address, open.field);
              return (
                <Field
                  key={key}
                  label={`${open.address} ${open.field === "alarmDefinition" ? "Alarmdefinition" : "Bemerkung"}`}
                  hint={`${open.text} – ${open.open} Wert${open.open === 1 ? "" : "e"} für «???», mit «;» getrennt (FA-508)`}
                  value={placeholders.get(key) ?? ""}
                  onChange={(event) => {
                    const updated = new Map(placeholders);
                    updated.set(key, event.target.value);
                    setPlaceholders(updated);
                  }}
                />
              );
            })}
            <table className="il-table">
              <caption className="il-visually-hidden">Objekte des neuen Feldgeräts</caption>
              <thead>
                <tr>
                  <th scope="col">Typ</th>
                  <th scope="col">BACnet Object Name</th>
                  <th scope="col">Description</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.objects.map((object) => (
                  <tr key={object.objectName}>
                    <td>
                      <TypeBadge type={object.type} />
                    </td>
                    <td className="il-td-name">{object.objectName}</td>
                    <td>{object.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
        {previewError === undefined ? null : <p className="il-field-error">{previewError}</p>}
      </form>
    </DeviceFormDialog>
  );
}
