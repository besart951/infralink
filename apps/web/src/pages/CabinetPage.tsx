import { canEditMasterData, lowerThanFirstPlant, suggestControllerLetter } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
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
import { ExportButton } from "../exports/ExportButton.tsx";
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
  const [renumber, setRenumber] = useState<RenumberTarget>();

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

  const confirmPlant = useMutation({
    mutationFn: async (plant: Detail["plants"][number]) =>
      unwrap(
        await api.POST("/plants/{id}/confirm", {
          params: { path: { id: plant.id }, header: tenantHeader(tenantId) },
          body: { version: plant.version },
        }),
      ),
    onSuccess: async (plant) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Anlage ${plant.code} bestätigt`, "ok");
    },
    onError: (error) => notify(message(error), "bad"),
  });

  if (cabinet.isError) {
    return (
      <section className="app-view">
        <title>Schaltschrank · InfraLink</title>
        <LoadError error={cabinet.error} onRetry={() => void cabinet.refetch()} />
      </section>
    );
  }
  const detail = cabinet.data;
  if (detail === undefined) {
    return (
      <section className="app-view">
        <title>Schaltschrank · InfraLink</title>
        <EmptyState title="Wird geladen …" />
      </section>
    );
  }
  const owner = member !== undefined && canEditMasterData(member);
  const controllerLink = (letter: string, plantCode?: number, plantId?: string) => (
    <Link
      className="il-mono"
      key={letter}
      to="/m/$tenantId/anlagen/$group/$cabinet/$controller"
      params={{
        tenantId,
        group: String(detail.buildingGroup.number).padStart(3, "0"),
        cabinet: detail.number.slice(4),
        controller: letter + "AA",
      }}
      search={plantId ? { plantId } : {}}
      aria-label={
        plantCode ? "Anlage " + plantCode + " bei " + letter + "AA" : "Controller " + letter + "AA"
      }
    >
      {letter}AA
    </Link>
  );
  const iws = detail.iwsCode === null ? "–" : `${detail.iwsCode.letter}${detail.iwsCode.number}`;

  return (
    <section className="app-view app-cabinet" aria-labelledby="cabinet-title">
      <title>{"Schaltschrank " + detail.number + " · InfraLink"}</title>
      <PanelHeader
        title={
          <span id="cabinet-title">
            <span className="il-mono">{detail.number}</span> {detail.name}
          </span>
        }
        actions={
          <div className="app-actions">
            <ExportButton
              tenantId={tenantId}
              label="B5 exportieren"
              request={async () =>
                unwrap(
                  await api.POST("/cabinets/{id}/exports", {
                    params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
                    body: { kind: "b5-xlsx" },
                  }),
                )
              }
            />
            {detail.hasB5Reference ? (
              <ExportButton
                tenantId={tenantId}
                label="B5-Referenz"
                accessibleName="B5-Referenz mit historischen Excel-Werten exportieren"
                request={async () =>
                  unwrap(
                    await api.POST("/cabinets/{id}/exports", {
                      params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
                      body: { kind: "b5-reference" },
                    }),
                  )
                }
              />
            ) : null}
            {detail.canEdit ? <Button onClick={() => setEditOpen(true)}>Bearbeiten</Button> : null}
            {detail.canEdit &&
            detail.suffix === 0 &&
            (owner || detail.numberStatus === "provisional") ? (
              <Button onClick={() => setRenumber({ kind: "cabinet" })}>Nummer ändern</Button>
            ) : null}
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
      {detail.importRemark === null ? null : (
        <p className="app-note">Anlagedatenbank: {detail.importRemark}</p>
      )}
      {detail.remark === null ? null : <p className="app-note">Bemerkung: {detail.remark}</p>}

      <div className="app-section-head">
        <h2 className="il-panel-label">Anlagen ({detail.plants.length})</h2>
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
                <th scope="col">Controller</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Raum</th>
                <th scope="col">Nummer</th>
                <th scope="col">Inhalt</th>
                {detail.canEdit ? (
                  <th scope="col">
                    <span className="il-visually-hidden">Aktionen</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {detail.plants.map((plant) => (
                <tr key={plant.id}>
                  <td className="il-mono">{plant.number}</td>
                  <td>
                    {detail.controllers.some((c) => c.plantIds.includes(plant.id)) ? (
                      <div className="app-actions">
                        {detail.controllers
                          .filter((c) => c.plantIds.includes(plant.id))
                          .map((c) => controllerLink(c.letter, plant.code, plant.id))}
                      </div>
                    ) : (
                      "–"
                    )}
                  </td>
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
                  {detail.canEdit ? (
                    <td>
                      <div className="app-actions">
                        {owner || plant.numberStatus === "provisional" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Nummer der Anlage ${plant.number} ändern`}
                            onClick={() => setRenumber({ kind: "plant", plant })}
                          >
                            Nummer ändern
                          </Button>
                        ) : null}
                        {owner && plant.numberStatus === "provisional" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Anlage ${plant.number} bestätigen`}
                            disabled={confirmPlant.isPending}
                            onClick={() => confirmPlant.mutate(plant)}
                          >
                            Bestätigen
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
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
                    {controllerLink(controller.letter)}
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
      {renumber === undefined ? null : (
        <RenumberDialog
          tenantId={tenantId}
          detail={detail}
          target={renumber}
          onClose={() => setRenumber(undefined)}
        />
      )}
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
          hint="Eigene Bemerkung in InfraLink; der Import der Anlagedatenbank ändert sie nicht."
          maxLength={500}
          value={remark}
          onChange={(event) => setRemark(event.target.value)}
        />
      </form>
    </Dialog>
  );
}

const KEEP = "keep";
const FOLLOW = "follow";

/**
 * Neue Anlage (FA-203) mit Progressive Disclosure: Anlageart eingeben, die nächste freie Nummer erscheint und wird
 * beim Speichern vom Server vergeben (geklärt am 9.12.2026). Eine eigene Nummer ist die Ausnahme.
 */
function PlantDialog({ tenantId, detail, onClose }: DialogProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [mode, setMode] = useState<"suggest" | "manual">("suggest");
  const [plantType, setPlantType] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [roomNumber, setRoomNumber] = useState(detail.roomNumber ?? "");
  const [adopt, setAdopt] = useState("");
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
  // Tiefer als die erste Anlage: übernimmt die Schaltschrank-Nr. sie? (FA-204, geklärt am 9.12.2026)
  const lower = ready && lowerThanFirstPlant(detail, codeValue);
  const group = String(detail.buildingGroup.number).padStart(3, "0");

  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/cabinets/{id}/plants", {
          params: { path: { id: detail.id }, header: tenantHeader(tenantId) },
          body: {
            // Automatisch: der Server vergibt die nächste freie Nummer in derselben Transaktion (FA-203).
            ...(mode === "suggest" ? { plantType: typeValue } : { code: codeValue }),
            name: name.trim(),
            roomNumber: roomNumber.trim() === "" ? null : roomNumber.trim(),
            withCabinet: lower && adopt === FOLLOW,
          },
        }),
      ),
    onSuccess: async (plant) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(
        lower && adopt === FOLLOW
          ? `Anlage ${group} ${plant.code} angelegt, Schaltschrank-Nr. ${group} ${plant.code} 00`
          : `Anlage ${group} ${plant.code} angelegt (provisorisch)`,
        "ok",
      );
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
            disabled={!ready || (lower && adopt === "") || create.isPending}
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
        <div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setMode(mode === "suggest" ? "manual" : "suggest")}
          >
            {mode === "suggest"
              ? "Ausnahme: Nummer selbst eingeben"
              : "Nummer automatisch vergeben"}
          </Button>
        </div>
        {ready ? (
          <>
            <output className="app-preview il-mono" aria-live="polite">
              {group} {codeValue}
              {mode === "suggest" ? " · wird automatisch vergeben" : ""}
            </output>
            {lower ? (
              <Field
                label={`Schaltschrank-Nr. ${detail.number} ändern?`}
                hint={`Die Anlage ist tiefer als die erste Anlage ${detail.firstPlant}.`}
                required
                value={adopt}
                options={[
                  { value: "", label: "– bitte wählen –" },
                  { value: FOLLOW, label: `Ja, Schaltschrank wird ${group} ${codeValue} 00` },
                  { value: KEEP, label: "Nein, unverändert lassen" },
                ]}
                onChange={(event) => setAdopt(event.target.value)}
              />
            ) : null}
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
  const suggested = suggestControllerLetter(
    detail.controllers.map((controller) => controller.letter),
  );
  const next = suggested.ok ? suggested.value : "?";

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

type RenumberTarget =
  | { readonly kind: "cabinet" }
  | { readonly kind: "plant"; readonly plant: Detail["plants"][number] };

type RenumberProps = {
  readonly tenantId: string;
  readonly detail: Detail;
  readonly target: RenumberTarget;
  readonly onClose: () => void;
};

/**
 * Nummer ändern (FA-204): Objektnamen werden umbenannt. Hängen Schrank-Nr. und erste Anlage zusammen, fragt der
 * Dialog nach, ob die andere Nummer mitgeht (geklärt am 8.12.2026); ohne Antwort wird nicht gespeichert.
 */
function RenumberDialog({ tenantId, detail, target, onClose }: RenumberProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const current = target.kind === "cabinet" ? detail.firstPlant : target.plant.code;
  const [code, setCode] = useState(String(current));
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string>();
  const group = String(detail.buildingGroup.number).padStart(3, "0");
  const value = Number(code);
  const valid = /^[1-9]\d{3}$/.test(code) && value !== current;
  const firstPlant = detail.plants.find((plant) => plant.code === detail.firstPlant);
  // Nur wenn die beiden Nummern heute übereinstimmen, stellt sich die Frage.
  // Eine tiefere Anlagenummer darf die Schrank-Nr. ebenfalls übernehmen (FA-204, geklärt am 9.12.2026).
  const linked =
    detail.suffix === 0 &&
    (target.kind === "cabinet"
      ? firstPlant !== undefined
      : target.plant.code === detail.firstPlant || (valid && lowerThanFirstPlant(detail, value)));
  const question =
    target.kind === "cabinet"
      ? `Anlage ${group} ${detail.firstPlant}`
      : `Schaltschrank-Nr. ${detail.number}`;

  const save = useMutation({
    mutationFn: async () => {
      const header = tenantHeader(tenantId);
      const follow = linked && choice === FOLLOW;
      if (target.kind === "cabinet") {
        unwrap(
          await api.POST("/cabinets/{id}/number", {
            params: { path: { id: detail.id }, header },
            body: { firstPlant: value, withPlant: follow, version: detail.version },
          }),
        );
        return follow
          ? `Schaltschrank und Anlage auf ${value} umnummeriert`
          : `Schaltschrank-Nr. ${group} ${value} 00 gespeichert`;
      }
      const result = unwrap(
        await api.POST("/plants/{id}/number", {
          params: { path: { id: target.plant.id }, header },
          body: { code: value, withCabinet: follow, version: target.plant.version },
        }),
      );
      const skipped =
        result.skipped.length === 0
          ? ""
          : `; ${result.skipped.length} Namen passen nicht zum Schema (PR-02)`;
      return `Anlage ${group} ${value}: ${result.renamed} Object Names umbenannt${result.cabinetRenumbered ? ", Schrank-Nr. mitgeführt" : ""}${skipped}`;
    },
    onSuccess: async (text) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(text, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  const ready = valid && (!linked || choice !== "");
  return (
    <Dialog
      open
      title={
        target.kind === "cabinet"
          ? `Nummer von ${detail.number} ändern`
          : `Nummer von ${target.plant.number} ändern`
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="renumber-form"
            variant="primary"
            disabled={!ready || save.isPending}
          >
            Speichern
          </Button>
        </>
      }
    >
      <form id="renumber-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label={target.kind === "cabinet" ? "Nummer der ersten Anlage" : "Anlagecode"}
          hint="Vierstellig ohne 0, z. B. 1112. Alle Objektnamen werden umbenannt und protokolliert."
          inputMode="numeric"
          maxLength={4}
          mono
          required
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        {valid && linked ? (
          <Field
            label={`${question} ebenfalls ändern?`}
            required
            value={choice}
            options={[
              { value: "", label: "– bitte wählen –" },
              {
                value: FOLLOW,
                label:
                  target.kind === "cabinet"
                    ? `Ja, Anlage wird ${group} ${value}`
                    : `Ja, Schaltschrank wird ${group} ${value} 00`,
              },
              { value: KEEP, label: "Nein, unverändert lassen" },
            ]}
            onChange={(event) => setChoice(event.target.value)}
          />
        ) : null}
      </form>
    </Dialog>
  );
}
