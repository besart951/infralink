import { hardwareLabel } from "../hardware-label.ts";
import { confirmPosition } from "../../api/plan-queries.ts";
import type { PlanScope } from "../../api/plan-queries.ts";
import { canRequestB4 } from "@infralink/domain";
import { useMember } from "../../api/use-member.ts";
import { NewRequest, DeviceRequests } from "../catalog/B4Requests.tsx";
import type { paths } from "@infralink/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormState } from "../../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../../drafts/DraftFormDialog.tsx";
import type { FormEvent } from "react";
import { useEffect, useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { deviceOptionsQuery, devicesKey } from "../../api/device-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { fieldErrors, problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Field, Flag, Tag, Toggle, TypeBadge } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";

type Props = {
  readonly plan?: {
    readonly scope: PlanScope;
    readonly positionId: string;
    readonly version: number;
    readonly label: string;
    readonly stale: boolean;
  };
  readonly tenantId: string;
  readonly controllerId: string;
  readonly mstp?: { readonly id: string; readonly gaDevice: string } | undefined;
  readonly initialPlantId: string | undefined;
  readonly onStateChange: (state: FormState) => void;
  readonly onClose: () => void;
  readonly onCreated?: (id: string) => void;
  /** Platzhalterwerte sind Ausführungsdaten (Pflichtenheft 2.3); ohne dieses Recht bleiben «???» offen. */
  readonly canFillPlaceholders: boolean;
};

const NONE = "";

/** Bisherige Auswahl für die nächste Stufe (FA-501). */
type Selection = {
  mstpDeviceId?: string;
  plantId?: string;
  systemPart?: string;
  apparatus?: string;
};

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
  plan,
  tenantId,
  controllerId,
  mstp,
  initialPlantId,
  onClose,
  onCreated,
  onStateChange,
  canFillPlaceholders,
}: Props) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);
  const notify = useNotify();
  const member = useMember(tenantId);
  const [requestOpen, setRequestOpen] = useState(false);
  const [initialPlant] = useState(initialPlantId ?? NONE);
  const [plantId, setPlantId] = useState(initialPlant);
  const [systemPart, setSystemPart] = useState(NONE);
  const [apparatus, setApparatus] = useState(NONE);
  const [templatePattern, setTemplatePattern] = useState(NONE);
  const [textIndividual, setTextIndividual] = useState<string>();
  const [position, setPosition] = useState(NONE);
  const [optionals, setOptionals] = useState<ReadonlySet<string>>(new Set());
  const [placeholders, setPlaceholders] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<{ message: string; atPosition: boolean }>();
  const positionId = useId();
  const positionConflict = error?.atPosition ? error.message : undefined;

  const selection: Selection = mstp ? { mstpDeviceId: mstp.id } : {};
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
  const data =
    plan && options.data
      ? {
          ...options.data,
          projectTemplates: options.data.projectTemplates.filter((t) => t.confirmed),
        }
      : options.data;
  const plant = data?.plants.find((entry) => entry.id === plantId);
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
  const positionError =
    position !== NONE && !/^(?:0?[1-9]|[1-9][0-9])$/.test(position)
      ? "Position von 01 bis 99 eingeben oder für den Vorschlag leer lassen."
      : undefined;
  const ready =
    plant !== undefined &&
    !options.isPlaceholderData &&
    !options.isError &&
    systemPart !== NONE &&
    apparatus !== NONE &&
    template !== undefined &&
    !positionError &&
    (position !== NONE || data?.position !== null);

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
    mstpDeviceId: mstp?.id ?? null,
    plantId,
    systemPart,
    apparatus,
    templatePattern: template ?? "",
    projectTemplateId: projectTemplate?.id ?? null,
    textIndividual: text === "" ? null : text,
    enabledOptionals: [...optionals],
    placeholderValues,
  };
  if (position !== NONE && !positionError) {
    body.position = Number(position);
  }
  const preview = useQuery({
    queryKey: [...devicesKey(tenantId, controllerId), "preview", body],
    queryFn: async () =>
      unwrap(
        await api.POST("/controllers/{id}/field-devices/preview", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body,
        }),
      ),
    enabled: ready,
    retry: false,
    placeholderData: keepPreviousData,
  });

  const currentPreview =
    ready && preview.isSuccess && !preview.isFetching && !preview.isPlaceholderData;
  const create = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(queryClient, session.data);
      if (plan && preview.data) {
        const result = await confirmPosition(plan.scope, {
          version: plan.version,
          positionId: plan.positionId,
          controllerId,
          kind: "create",
          previewKey: preview.data.previewKey,
          device: { ...body, position: preview.data.position },
        });
        return { id: result.deviceId };
      }
      if (plan) {
        throw new Error("Keine aktuelle Vorschau");
      }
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
      onCreated?.(created.id);
      onClose();
    },
    onError: (failure) => {
      const problem = problemOf(failure);
      const atPosition = problem && fieldErrors(problem).get("position");
      setError({
        atPosition: atPosition !== undefined,
        message: atPosition ?? problem?.message ?? "Keine Verbindung. Bitte erneut versuchen.",
      });
    },
  });

  const canSubmit =
    currentPreview &&
    !create.isPending &&
    !positionConflict &&
    (!plan || (!plan.stale && preview.data?.b4 === "ok"));
  useEffect(() => {
    if (positionConflict && !create.isPending) {
      document.getElementById(positionId)?.focus();
    }
  }, [positionConflict, positionId, create.isPending]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit) {
      create.mutate();
    }
  }

  const roomPart = data?.systemParts.some((part) => part.code === "R01") === true;
  const zonePart = data?.systemParts.some((part) => part.code === "Z01") === true;
  const systemPartOptions = [
    { value: NONE, label: "Bitte wählen" },
    ...(data?.systemParts ?? [])
      .filter((part) => part.code !== "R01" && part.code !== "Z01")
      .map((part) => ({
        value: part.code,
        label: part.code === part.name ? part.code : `${part.code} ${part.name}`,
      })),
    ...(data?.rooms ?? [])
      .filter((entry) => (entry.code.startsWith("R") ? roomPart : zonePart))
      .map((entry) => ({
        value: entry.code,
        label: [
          ...new Set([entry.code, entry.name.trim(), entry.roomNumber.trim()].filter(Boolean)),
        ].join(" "),
      })),
  ];
  const previewError =
    ready && preview.isError
      ? (problemOf(preview.error)?.message ?? "Vorschau konnte nicht geladen werden.")
      : undefined;
  const noParts =
    plant !== undefined && !options.isPlaceholderData && systemPartOptions.length === 1;
  function resetTemplate() {
    setTemplatePattern(NONE);
    setOptionals(new Set());
    setPlaceholders(new Map());
    setError(undefined);
  }

  return (
    <DraftFormDialog
      onStateChange={onStateChange}
      dirty={
        plantId !== initialPlant ||
        systemPart !== NONE ||
        position !== NONE ||
        textIndividual !== undefined ||
        optionals.size > 0 ||
        placeholders.size > 0
      }
      saving={create.isPending}
      wide
      title={
        plan
          ? "Neues Gerät · " + plan.label
          : mstp
            ? "Feldgerät anlegen · " + mstp.gaDevice
            : "Feldgerät anlegen"
      }
      onClose={onClose}
      submit={
        <Button type="submit" form="device-form" variant="primary" disabled={!canSubmit}>
          {plan ? "Anlegen und verknüpfen" : "Anlegen"}
        </Button>
      }
    >
      <form inert={create.isPending} id="device-form" className="app-form" onSubmit={submit}>
        {plan ? (
          <p>{plan.label} · Nur freigegebene Vorlagen. Die Plan-BMK bleibt im Schema.</p>
        ) : null}
        {plan?.stale ? (
          <p role="alert" className="il-field-error">
            Der Plan hat sich geändert. Bitte die Position erneut öffnen.
          </p>
        ) : null}
        <p className="il-field-error app-form-alert" role="alert">
          {error?.atPosition ? "" : (error?.message ?? "")}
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
            setTextIndividual(undefined);
            setSystemPart(NONE);
            setApparatus(NONE);
            resetTemplate();
          }}
        />
        {options.isError ? (
          <div role="alert">
            Auswahl konnte nicht geladen werden.{" "}
            <Button type="button" onClick={() => void options.refetch()}>
              Erneut versuchen
            </Button>
          </div>
        ) : options.isPending || (options.isPlaceholderData && systemPart === NONE) ? (
          <p role="status">Auswahl wird geladen …</p>
        ) : plantId === NONE ? null : plant === undefined ? (
          <p role="alert">
            Diese Anlage ist nicht mehr zugeordnet. Bitte eine andere Anlage wählen.
          </p>
        ) : noParts ? (
          <p role="status">
            {data?.systemParts.length === 0
              ? "Für Anlage " +
                plant.code +
                " sind in dieser Katalogversion keine Anlageteile in B4 freigegeben."
              : "Für diese Anlage sind noch keine passenden Räume oder Zonen erfasst."}
          </p>
        ) : (
          <Field
            label="Anlageteil, Raum oder Zone"
            hint="Wählen Sie einen für diese Anlage in B4 freigegebenen Eintrag."
            value={systemPart}
            options={systemPartOptions}
            onChange={(event) => {
              setSystemPart(event.target.value);
              setApparatus(NONE);
              resetTemplate();
              setTextIndividual(undefined);
            }}
          />
        )}
        {!plan && plant && !options.isPlaceholderData && member && canRequestB4(member) ? (
          <>
            <DeviceRequests tenantId={tenantId} plantCode={plant.code} userId={member.userId} />
            <Button type="button" onClick={() => setRequestOpen(true)}>
              Fehlende B4-Kombination beantragen
            </Button>
          </>
        ) : null}
        {systemPart === NONE ||
        (options.isPlaceholderData && apparatus === NONE) ||
        options.isError ? null : (
          <Field
            label="Apparat"
            value={apparatus}
            options={[
              { value: NONE, label: "Bitte wählen" },
              ...(data?.apparatus ?? []).map((entry) => ({
                value: entry.code,
                label: entry.code === entry.name ? entry.code : `${entry.code} ${entry.name}`,
              })),
            ]}
            onChange={(event) => {
              setApparatus(event.target.value);
              resetTemplate();
            }}
          />
        )}
        {options.isPlaceholderData && systemPart !== NONE ? (
          <p role="status">Auswahl wird geladen …</p>
        ) : null}
        {apparatus === NONE ||
        data === undefined ||
        options.isPlaceholderData ||
        options.isError ? null : data.templates.length === 0 &&
          data.projectTemplates.length === 0 ? (
          <p className="il-field-error">
            {plan
              ? "Keine freigegebene Vorlage für diese Kombination."
              : "Keine Vorlage für diese Kombination im Katalog."}
          </p>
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
                  label: `${entry.pattern} ${entry.title}${plan ? " · V" + entry.version : ""} (${entry.objectCount} + ${entry.optionalCount} opt.)`,
                })),
                ...data.projectTemplates.map((entry) => ({
                  value: `project:${entry.id}`,
                  label: `${entry.label} ${entry.title}${plan ? " · V" + entry.version : ""} (${entry.objectCount} + ${entry.optionalCount} opt.)`,
                })),
              ]}
              onChange={(event) => {
                resetTemplate();
                setTemplatePattern(event.target.value);
              }}
            />
            <div className="app-form-row">
              <Field
                id={positionId}
                label="Position"
                mono
                inputMode="numeric"
                hint={
                  data.position === null
                    ? "Keine Position mehr frei."
                    : `Vorschlag ${data.position}`
                }
                placeholder={data.position === null ? "" : String(data.position)}
                error={positionError ?? positionConflict}
                value={position}
                onChange={(event) => {
                  setPosition(event.target.value);
                  if (positionConflict) {
                    setError(undefined);
                  }
                }}
              />
              <Field
                label="Text individuell"
                hint={
                  room === undefined
                    ? undefined
                    : room.roomNumber === ""
                      ? "Raumnummer offen. Prüfen Sie die Nummer bei der Anlage oder am Feldgerät."
                      : "Die Raumnummer wird übernommen. Sie können den Text anpassen."
                }
                value={text}
                onChange={(event) => setTextIndividual(event.target.value)}
              />
            </div>
          </>
        )}
        {ready && preview.isFetching ? <p role="status">Vorschau wird geladen …</p> : null}
        {ready && preview.data !== undefined ? (
          <section className="app-preview" aria-label="Vorschau" aria-busy={preview.isFetching}>
            {currentPreview ? (
              <p>
                <Tag>{preview.data.fieldDeviceName}</Tag>{" "}
                {preview.data.b4 === "pending" ? (
                  <Flag kind="alarm">wartet auf B4-Freigabe</Flag>
                ) : null}
                {preview.data.b4 === "retiring" ? (
                  <Flag kind="alarm">Kombination läuft aus</Flag>
                ) : null}
              </p>
            ) : null}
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
                  hint={`${open.text} – ${open.open} Wert${open.open === 1 ? "" : "e"} für «???», mit Strichpunkt trennen`}
                  value={placeholders.get(key) ?? ""}
                  onChange={(event) => {
                    const updated = new Map(placeholders);
                    updated.set(key, event.target.value);
                    setPlaceholders(updated);
                  }}
                />
              );
            })}
            {currentPreview ? (
              <table className="il-table">
                <caption className="il-visually-hidden">Objekte des neuen Feldgeräts</caption>
                <thead>
                  <tr>
                    <th scope="col">Typ</th>
                    <th scope="col">BACnet Object Name</th>
                    <th scope="col">Description</th>
                    <th scope="col">Meldeklasse (NC)</th>
                    {plan ? <th scope="col">I/O der Vorlage</th> : null}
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
                      <td className="il-mono">{object.notificationClass ?? "–"}</td>
                      {plan ? <td>{hardwareLabel(object.hwPoints) || "–"}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </section>
        ) : null}
        {previewError === undefined ? null : <p className="il-field-error">{previewError}</p>}
      </form>
      {requestOpen && plant && member && canRequestB4(member) ? (
        <NewRequest
          tenantId={tenantId}
          initialPlantCode={plant.code}
          initialSystemPart={data?.systemParts.find((part) => part.code === systemPart)?.code}
          onClose={() => setRequestOpen(false)}
        />
      ) : null}
    </DraftFormDialog>
  );
}
