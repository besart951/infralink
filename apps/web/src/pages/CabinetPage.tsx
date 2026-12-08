import { canEditMasterData } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import {
  buildingGroupsQuery,
  cabinetQuery,
  countLabel,
  structureKey,
} from "../api/structure-queries.ts";
import { useMember } from "../api/use-member.ts";
import {
  Breadcrumb,
  Button,
  Dialog,
  EmptyState,
  Field,
  MetaBar,
  PanelHeader,
  Tag,
  Toggle,
} from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";
import { LoadError } from "../feedback/LoadError.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";

const route = getRouteApi("/m/$tenantId/schraenke/$cabinetId");

type Detail = NonNullable<ReturnType<typeof useCabinet>["data"]>;

function useCabinet(tenantId: string, cabinetId: string) {
  return useQuery(cabinetQuery(tenantId, cabinetId));
}

function message(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

const STATUS_LABEL = { provisional: "provisorisch", confirmed: "bestätigt" } as const;

/**
 * Schaltschrank mit Kopfdaten, Anlagen und Controllern (Pflichtenheft 3.3, FA-203 bis FA-208). Was jemand nicht
 * ändern darf, erscheint nur lesend; der Server prüft trotzdem jede Änderung.
 */
export function CabinetPage() {
  const { tenantId, cabinetId } = route.useParams();
  const cabinet = useCabinet(tenantId, cabinetId);
  const member = useMember(tenantId);
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [editOpen, setEditOpen] = useState(false);
  const [plantOpen, setPlantOpen] = useState(false);
  const [controllerOpen, setControllerOpen] = useState(false);

  const confirm = useMutation({
    mutationFn: async (detail: Detail) =>
      unwrap(
        await api.POST("/cabinets/{id}/confirm", {
          params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
          body: { version: detail.version },
        }),
      ),
    onSuccess: async (row) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Schaltschrank ${row.number} bestätigt`, "ok");
    },
    onError: (error) => notify(message(error), "bad"),
  });

  if (cabinet.isError) {
    return (
      <section className="app-view">
        <LoadError error={cabinet.error} onRetry={() => void cabinet.refetch()} />
      </section>
    );
  }
  const detail = cabinet.data;
  if (detail === undefined) {
    return (
      <section className="app-view">
        <EmptyState title="Wird geladen …" />
      </section>
    );
  }
  const owner = member !== undefined && canEditMasterData(member);
  const iws = detail.iwsCode === null ? "–" : `${detail.iwsCode.letter}${detail.iwsCode.number}`;

  return (
    <section className="app-view" aria-labelledby="cabinet-title">
      <PanelHeader
        title={
          <span id="cabinet-title">
            <span className="il-mono">{detail.number}</span> {detail.name}
          </span>
        }
        actions={
          <div className="app-actions">
            {detail.canEdit ? <Button onClick={() => setEditOpen(true)}>Bearbeiten</Button> : null}
            {owner && detail.numberStatus === "provisional" ? (
              <Button
                variant="primary"
                disabled={confirm.isPending}
                onClick={() => confirm.mutate(detail)}
              >
                Nummer bestätigen
              </Button>
            ) : null}
          </div>
        }
      />
      <Breadcrumb
        items={[
          { label: String(detail.buildingGroup.number).padStart(3, "0"), kind: "code" },
          { label: detail.number.slice(4), kind: "current" },
        ]}
      />
      <MetaBar
        items={[
          {
            label: "Gebäudegruppe",
            value: `${detail.buildingGroup.number} ${detail.buildingGroup.name}`,
          },
          { label: "IWS", value: iws },
          { label: "Raum", value: detail.roomNumber ?? "–" },
          {
            label: "Nummer",
            value: STATUS_LABEL[detail.numberStatus],
            tone: detail.numberStatus === "confirmed" ? "ok" : "accent",
          },
          { label: "Inhalt", value: countLabel(detail.counts) },
        ]}
      />
      {detail.importIssue === null ? null : (
        <p className="app-note" role="note">
          Import: {detail.importIssue}
        </p>
      )}
      {detail.remark === null ? null : <p className="app-note">{detail.remark}</p>}

      <div className="app-section-head">
        <h2 className="il-panel-label">Anlagen</h2>
        {detail.canEdit ? (
          <Button icon="plus" onClick={() => setPlantOpen(true)}>
            Anlage
          </Button>
        ) : null}
      </div>
      {detail.plants.length === 0 ? (
        <EmptyState title="Keine Anlagen" text="Dieser Schaltschrank hat noch keine Anlage." />
      ) : (
        <TableScroll label="Anlagen">
          <table className="il-table app-table">
            <thead>
              <tr>
                <th scope="col">Anlage</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Raum</th>
                <th scope="col">Nummer</th>
                <th scope="col">Inhalt</th>
              </tr>
            </thead>
            <tbody>
              {detail.plants.map((plant) => (
                <tr key={plant.id}>
                  <td className="il-mono">{plant.number}</td>
                  <td className="il-td-name">
                    {plant.name}
                    {plant.importIssue === null ? null : (
                      <span className="il-field-hint app-row-issue">
                        Import: {plant.importIssue}
                      </span>
                    )}
                  </td>
                  <td>{plant.roomNumber ?? "–"}</td>
                  <td>
                    <Tag>{STATUS_LABEL[plant.numberStatus]}</Tag>
                  </td>
                  <td>{countLabel(plant.counts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      <div className="app-section-head">
        <h2 className="il-panel-label">SPS-Controller</h2>
        {detail.canEdit ? (
          <Button icon="plus" onClick={() => setControllerOpen(true)}>
            Controller
          </Button>
        ) : null}
      </div>
      {detail.controllers.length === 0 ? (
        <EmptyState title="Keine Controller" text="Der erste Controller erhält den Buchstaben A." />
      ) : (
        <TableScroll label="SPS-Controller">
          <table className="il-table app-table">
            <thead>
              <tr>
                <th scope="col">GA-Gerät</th>
                <th scope="col">Device Name</th>
                <th scope="col">Instance</th>
                <th scope="col">IP</th>
                <th scope="col">Anlagen</th>
                <th scope="col">Inhalt</th>
              </tr>
            </thead>
            <tbody>
              {detail.controllers.map((controller) => (
                <tr key={controller.id}>
                  <td className="il-mono">
                    {controller.letter}AA
                    {controller.mstpDevices.map((device) => (
                      <span key={device.id} className="il-field-hint app-row-issue">
                        {device.gaDevice} {device.name}
                      </span>
                    ))}
                  </td>
                  <td className="il-mono">{controller.deviceName ?? "–"}</td>
                  <td className="il-mono">{controller.deviceInstance}</td>
                  <td className="il-mono">
                    {controller.ipAddress === "" ? "–" : controller.ipAddress}
                  </td>
                  <td className="il-mono">
                    {detail.plants
                      .filter((plant) => controller.plantIds.includes(plant.id))
                      .map((plant) => plant.code)
                      .join(", ") || "–"}
                  </td>
                  <td>{countLabel(controller.counts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      {editOpen ? (
        <EditCabinetDialog tenantId={tenantId} detail={detail} onClose={() => setEditOpen(false)} />
      ) : null}
      {plantOpen ? (
        <PlantDialog tenantId={tenantId} detail={detail} onClose={() => setPlantOpen(false)} />
      ) : null}
      {controllerOpen ? (
        <ControllerDialog
          tenantId={tenantId}
          detail={detail}
          onClose={() => setControllerOpen(false)}
        />
      ) : null}
    </section>
  );
}

type DialogProps = {
  readonly tenantId: string;
  readonly detail: Detail;
  readonly onClose: () => void;
};

function EditCabinetDialog({ tenantId, detail, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const groups = useQuery(buildingGroupsQuery(tenantId));
  const [name, setName] = useState(detail.name);
  const [roomNumber, setRoomNumber] = useState(detail.roomNumber ?? "");
  const [iwsCodeId, setIwsCodeId] = useState(detail.iwsCodeId ?? "");
  const [remark, setRemark] = useState(detail.remark ?? "");
  const [error, setError] = useState<string>();
  // Nur IWS-Codes der eigenen Gebäudegruppe sind wählbar (FA-201).
  const iwsOptions =
    groups.data?.find((group) => group.id === detail.buildingGroupId)?.iwsCodes ?? [];

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/cabinets/{id}", {
          params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
          body: {
            name: name.trim(),
            roomNumber: roomNumber.trim() === "" ? null : roomNumber.trim(),
            iwsCodeId: iwsCodeId === "" ? null : iwsCodeId,
            remark: remark.trim() === "" ? null : remark.trim(),
            version: detail.version,
          },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Schaltschrank ${detail.number} gespeichert`, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Dialog
      open
      title={`Schaltschrank ${detail.number}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" form="cabinet-form" variant="primary" disabled={save.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      <form id="cabinet-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Bezeichnung"
          required
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="Raum-Nr."
          value={roomNumber}
          onChange={(event) => setRoomNumber(event.target.value)}
        />
        <Field
          label="IWS-Code"
          hint="Ein neuer IWS-Code benennt alle Objektnamen dieses Schaltschranks um."
          value={iwsCodeId}
          options={[
            { value: "", label: "– kein IWS-Code –" },
            ...iwsOptions.map((iws) => ({ value: iws.id, label: `${iws.letter}${iws.number}` })),
          ]}
          onChange={(event) => setIwsCodeId(event.target.value)}
        />
        <Field
          label="Bemerkung"
          value={remark}
          onChange={(event) => setRemark(event.target.value)}
        />
      </form>
    </Dialog>
  );
}

/**
 * Neue Anlage (FA-203) mit Progressive Disclosure: zuerst Vorschlag oder eigene Nummer, beim Vorschlag die
 * Anlageart; der vorgeschlagene Code erscheint, bevor die Bezeichnung verlangt wird.
 */
function PlantDialog({ tenantId, detail, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [mode, setMode] = useState<"suggest" | "manual">("suggest");
  const [plantType, setPlantType] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [roomNumber, setRoomNumber] = useState(detail.roomNumber ?? "");
  const [error, setError] = useState<string>();
  const typeValue = Number(plantType);
  const typeValid = /^[1-9][1-9]$/.test(plantType);
  const suggestion = useQuery({
    queryKey: [...structureKey(tenantId), "suggestion", detail.buildingGroupId, typeValue],
    enabled: mode === "suggest" && typeValid,
    queryFn: async () =>
      unwrap(
        await api.GET("/building-groups/{id}/suggestions", {
          params: {
            path: { id: detail.buildingGroupId },
            header: tenantHeader(tenantId),
            query: { plantType: typeValue },
          },
        }),
      ),
  });
  const codeValue = mode === "suggest" ? suggestion.data?.plantCode : Number(code);
  const ready =
    codeValue !== undefined &&
    Number.isInteger(codeValue) &&
    codeValue >= 1000 &&
    codeValue <= 9999;

  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/cabinets/{id}/plants", {
          params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
          body: {
            code: codeValue,
            name: name.trim(),
            roomNumber: roomNumber.trim() === "" ? null : roomNumber.trim(),
          },
        }),
      ),
    onSuccess: async (plant) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Anlage ${detail.buildingGroup.number} ${plant.code} angelegt (provisorisch)`, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog
      open
      title="Anlage anlegen"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="plant-form"
            variant="primary"
            disabled={!ready || create.isPending}
          >
            Anlegen
          </Button>
        </>
      }
    >
      <form id="plant-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Nummer"
          value={mode}
          options={[
            { value: "suggest", label: "Nächste freie Nummer vorschlagen" },
            { value: "manual", label: "Nummer selbst eingeben" },
          ]}
          onChange={(event) => setMode(event.target.value === "manual" ? "manual" : "suggest")}
        />
        {mode === "suggest" ? (
          <Field
            label="Anlageart"
            hint="Zweistellig ohne 0, z. B. 21 für Kälte."
            inputMode="numeric"
            maxLength={2}
            mono
            required
            value={plantType}
            error={
              suggestion.isError
                ? message(suggestion.error)
                : plantType !== "" && !typeValid
                  ? "Zwei Ziffern 1–9, z. B. 21."
                  : undefined
            }
            onChange={(event) => setPlantType(event.target.value)}
          />
        ) : (
          <Field
            label="Anlagecode"
            hint="Anlageart und Laufnummer, z. B. 2111 (PR-08: keine Stelle 0)."
            inputMode="numeric"
            maxLength={4}
            mono
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        )}
        {ready ? (
          <>
            <output className="app-preview il-mono" aria-live="polite">
              {String(detail.buildingGroup.number).padStart(3, "0")} {codeValue}
            </output>
            <Field
              label="Bezeichnung"
              required
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              label="Raum-Nr."
              value={roomNumber}
              onChange={(event) => setRoomNumber(event.target.value)}
            />
          </>
        ) : null}
      </form>
    </Dialog>
  );
}

/** Neuer Controller: Buchstabe und Device Instance schlägt der Server vor (FA-205, FA-206); Anlagen nur aus diesem Schrank (FA-208). */
function ControllerDialog({ tenantId, detail, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [fields, setFields] = useState({
    description: "",
    location: "",
    ipAddress: "",
    subnetMask: "",
    gateway: "",
    vlan: "",
    deviceInstance: "",
  });
  const [plantIds, setPlantIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const next = String.fromCodePoint(65 + detail.controllers.length);

  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/cabinets/{id}/controllers", {
          params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
          body: {
            description: fields.description,
            location: fields.location,
            ipAddress: fields.ipAddress,
            subnetMask: fields.subnetMask,
            gateway: fields.gateway,
            vlan: fields.vlan.trim() === "" ? null : fields.vlan,
            deviceInstance:
              fields.deviceInstance.trim() === "" ? undefined : Number(fields.deviceInstance),
            plantIds: [...plantIds],
          },
        }),
      ),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(
        `Controller ${saved.controller.letter}AA angelegt, Instance ${saved.controller.deviceInstance}` +
          (saved.gatewayOutsideSubnet
            ? ". Hinweis: Gateway liegt ausserhalb des Subnetzes (PR-10)."
            : ""),
        saved.gatewayOutsideSubnet ? "info" : "ok",
      );
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });

  function set(field: keyof typeof fields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog
      open
      wide
      title={`Controller ${next}AA anlegen`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="controller-form"
            variant="primary"
            disabled={create.isPending}
          >
            Anlegen
          </Button>
        </>
      }
    >
      <form id="controller-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Device Instance"
          hint="Leer lassen für den Vorschlag aus IWS, Buchstabe und Gebäudegruppe (FA-206)."
          inputMode="numeric"
          mono
          value={fields.deviceInstance}
          onChange={(event) => set("deviceInstance", event.target.value)}
        />
        <Field
          label="Description"
          value={fields.description}
          onChange={(event) => set("description", event.target.value)}
        />
        <Field
          label="Location"
          value={fields.location}
          onChange={(event) => set("location", event.target.value)}
        />
        <div className="app-form-row">
          <Field
            label="IP-Adresse"
            mono
            inputMode="decimal"
            value={fields.ipAddress}
            onChange={(event) => set("ipAddress", event.target.value)}
          />
          <Field
            label="Subnetzmaske"
            mono
            inputMode="decimal"
            value={fields.subnetMask}
            onChange={(event) => set("subnetMask", event.target.value)}
          />
          <Field
            label="Gateway"
            mono
            inputMode="decimal"
            value={fields.gateway}
            onChange={(event) => set("gateway", event.target.value)}
          />
          <Field
            label="VLAN"
            mono
            value={fields.vlan}
            onChange={(event) => set("vlan", event.target.value)}
          />
        </div>
        {detail.plants.length === 0 ? null : (
          <fieldset className="app-fieldset">
            <legend className="il-panel-label">Gesteuerte Anlagen</legend>
            {detail.plants.map((plant) => (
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
        )}
      </form>
    </Dialog>
  );
}
