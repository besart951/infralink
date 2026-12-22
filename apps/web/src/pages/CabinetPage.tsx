import {
  controllerGaDevice,
  canEditMasterData,
  lowerThanFirstPlant,
  structureNameWarning,
} from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useId, useState } from "react";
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
} from "../design-system/index.ts";
import { UnsavedChangesGuard } from "../drafts/UnsavedChangesGuard.tsx";
import type { FormState } from "../drafts/DraftFormDialog.tsx";
import { ExportButton } from "../exports/ExportButton.tsx";
import { useNotify } from "../feedback/toaster.tsx";
import { LoadError } from "../feedback/LoadError.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";

import { ControllerDialog } from "./controller/ControllerDialog.tsx";
import { ControllerPlants } from "./controller/ControllerPlants.tsx";
import { MstpDialog } from "./controller/MstpDialog.tsx";
import { PlantDetailsDialog } from "./PlantDetailsDialog.tsx";
import { PlantRooms } from "./PlantRooms.tsx";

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
  const [formState, setFormState] = useState<FormState>();
  const [plantIdOpen, setPlantIdOpen] = useState<string>();
  const [roomsFor, setRoomsFor] = useState<string>();
  const [controllerOpen, setControllerOpen] = useState<string>();
  const [bus, setBus] = useState<{ controllerId: string; deviceId?: string }>();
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

  // FA-554. Ein vorübergehender Refetch-Fehler darf offene Dialoge nicht aushängen.
  // Bei Rechteentzug oder gelöschtem Ziel keine zwischengespeicherten Daten anzeigen.
  const status = problemOf(cabinet.error)?.status;
  if (cabinet.isError && (!cabinet.data || status === 401 || status === 403 || status === 404)) {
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
  const current = detail.controllers.find((row) => row.id === controllerOpen);
  const dataPlant = detail.plants.find((plant) => plant.id === plantIdOpen);
  const roomPlant = detail.plants.find((plant) => plant.id === roomsFor);
  const owner = member !== undefined && canEditMasterData(member);
  const busParent = detail.controllers.find((row) => row.id === bus?.controllerId);
  const busDevice = busParent?.mstpDevices.find((row) => row.id === bus?.deviceId);
  const controllerLink = (
    gaDevice: string,
    plantCode?: number,
    plantId?: string,
    busName?: string,
  ) =>
    detail.canOpenObjectLists ? (
      <Link
        className="il-mono"
        key={gaDevice}
        to="/m/$tenantId/anlagen/$group/$cabinet/$controller"
        params={{
          tenantId,
          group: String(detail.buildingGroup.number).padStart(3, "0"),
          cabinet: detail.number.slice(4),
          controller: gaDevice,
        }}
        search={plantId ? { plantId } : {}}
        aria-label={
          plantCode
            ? "Anlage " + plantCode + " bei " + gaDevice
            : busName !== undefined
              ? "MS/TP-Gerät " + gaDevice + " " + busName
              : "Controller " + gaDevice
        }
      >
        {gaDevice}
      </Link>
    ) : (
      <span key={gaDevice} className="il-mono">
        {gaDevice}
      </span>
    );
  const iws = detail.iwsCode === null ? "–" : `${detail.iwsCode.letter}${detail.iwsCode.number}`;

  return (
    <section className="app-view app-cabinet" aria-labelledby="cabinet-title">
      <title>{"Schaltschrank " + detail.number + " · InfraLink"}</title>
      <UnsavedChangesGuard
        dirty={formState?.dirty === true || formState?.saving === true}
        formSaving={formState?.saving === true}
        onDiscard={() => {
          setRoomsFor(undefined);
          setPlantIdOpen(undefined);
          setBus(undefined);
        }}
      />
      <PanelHeader
        title={
          <span id="cabinet-title">
            <span className="il-mono">{detail.number}</span> {detail.name}
          </span>
        }
        actions={
          <div className="app-actions">
            {detail.canOpenObjectLists ? (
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
            ) : null}
            {detail.canOpenObjectLists && detail.hasB5Reference ? (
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
      {cabinet.isError ? (
        <LoadError error={cabinet.error} onRetry={() => void cabinet.refetch()} />
      ) : null}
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
          { label: "Sektor", value: detail.buildingGroup.sector || "–" },
          { label: "IWS", value: iws },
          { label: "Schrankstandort", value: detail.roomNumber ?? "–" },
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
            Anlage anlegen
          </Button>
        ) : null}
      </div>
      {detail.plants.length === 0 ? (
        <EmptyState title="Keine Anlagen" text="Dieser Schaltschrank hat noch keine Anlage." />
      ) : (
        <TableScroll label="Anlagen">
          <table className="il-table app-table app-plant-table">
            <thead>
              <tr>
                <th scope="col">Anlage</th>
                <th scope="col">Controller</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Anlagenstandort</th>
                <th scope="col">Nummer</th>
                <th scope="col">Inhalt</th>
                <th scope="col">
                  <span className="il-visually-hidden">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {detail.plants.map((plant) => (
                <tr key={plant.id}>
                  <td className="il-mono">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="app-plant-link"
                      aria-label={`Anlage ${plant.number} · Stammdaten und Notiz`}
                      onClick={() => setPlantIdOpen(plant.id)}
                    >
                      {plant.number}
                    </Button>
                  </td>
                  <td>
                    {detail.controllers.some((c) => c.plantIds.includes(plant.id)) ? (
                      <div className="app-actions">
                        {detail.controllers
                          .filter((c) => c.plantIds.includes(plant.id))
                          .map((c) =>
                            controllerLink(controllerGaDevice(c.letter), plant.code, plant.id),
                          )}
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
                  <td>
                    <div className="app-actions">
                      <Button
                        size="sm"
                        aria-label={`Räume und Zonen der Anlage ${plant.number}`}
                        onClick={() => setRoomsFor(plant.id)}
                      >
                        Räume und Zonen
                      </Button>
                      {detail.canEdit && (owner || plant.numberStatus === "provisional") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Nummer der Anlage ${plant.number} ändern`}
                          onClick={() => setRenumber({ kind: "plant", plant })}
                        >
                          Nummer ändern
                        </Button>
                      ) : null}
                      {detail.canEdit && owner && plant.numberStatus === "provisional" ? (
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
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      <div className="app-section-head">
        <h2 className="il-panel-label">SPS-Controller</h2>
        {detail.canEdit ? (
          detail.controllerSuggestion ? (
            <Button icon="plus" onClick={() => setControllerOpen("new")}>
              Controller
            </Button>
          ) : (
            <span className="il-field-hint">Alle Controller-Buchstaben sind vergeben.</span>
          )
        ) : null}
      </div>
      {detail.canOpenObjectLists ? null : (
        <p className="il-td-meta">
          Objektlisten und B5-Export sind nur mit Zugang zu einem offenen Projekt verfügbar.
        </p>
      )}
      {detail.controllers.length === 0 ? (
        <EmptyState
          title="Keine Controller"
          text={
            detail.controllerSuggestion
              ? "Nächste freie Kennung " +
                controllerGaDevice(detail.controllerSuggestion.letter) +
                "."
              : "Diesem Schaltschrank ist noch kein Controller zugeordnet."
          }
        />
      ) : (
        <TableScroll label="SPS-Controller">
          <table className="il-table app-table app-sps-table">
            <thead>
              <tr>
                <th scope="col">GA-Gerät</th>
                <th scope="col">SPS-Beschreibung</th>
                <th scope="col">Device Name</th>
                <th scope="col">Instance</th>
                <th scope="col">IP</th>
                <th scope="col">Anlagen</th>
                <th scope="col">Inhalt</th>
              </tr>
            </thead>
            {detail.controllers.map((controller) => (
              <tbody key={controller.id}>
                <tr>
                  <td>
                    <div className="app-actions">
                      {controllerLink(controllerGaDevice(controller.letter))}
                      {controller.canEditStructure ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`MS/TP-Gerät bei ${controllerGaDevice(controller.letter)} anlegen`}
                          onClick={() => setBus({ controllerId: controller.id })}
                        >
                          + MS/TP
                        </Button>
                      ) : null}
                    </div>
                  </td>
                  <td className="app-sps-description">
                    <span>{controller.description || "–"}</span>
                    <span className="il-td-meta">
                      {controller.location ? "Einbauort " + controller.location : "Einbauort offen"}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={"Kopfdaten " + controllerGaDevice(controller.letter)}
                      onClick={() => setControllerOpen(controller.id)}
                    >
                      Kopfdaten
                    </Button>
                  </td>
                  <td className="il-mono">{controller.deviceName ?? "–"}</td>
                  <td className="il-mono">{controller.deviceInstance}</td>
                  <td className="il-mono">
                    {controller.ipAddress === "" ? "–" : controller.ipAddress}
                  </td>
                  <td>
                    <ControllerPlants
                      tenantId={tenantId}
                      plants={detail.plants}
                      controller={controller}
                    />
                  </td>
                  <td>{countLabel(controller.counts)}</td>
                </tr>
                {controller.mstpDevices.map((device) => (
                  <tr key={device.id} className="app-sps-bus">
                    <td>
                      <div className="app-actions">
                        {controllerLink(device.gaDevice, undefined, undefined, device.name)}
                        <span className="il-td-meta">
                          MS/TP an {controllerGaDevice(controller.letter)}
                        </span>
                      </div>
                    </td>
                    <td colSpan={5}>
                      <div className="app-actions">
                        <span>{device.name || "–"}</span>
                        {controller.canEditStructure ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`MS/TP-Gerät ${device.gaDevice} umbenennen`}
                            onClick={() =>
                              setBus({ controllerId: controller.id, deviceId: device.id })
                            }
                          >
                            Umbenennen
                          </Button>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className="il-td-meta">davon {countLabel(device.counts)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </TableScroll>
      )}

      {editOpen ? (
        <EditCabinetDialog tenantId={tenantId} detail={detail} onClose={() => setEditOpen(false)} />
      ) : null}
      {dataPlant ? (
        <PlantDetailsDialog
          onStateChange={setFormState}
          tenantId={tenantId}
          plant={dataPlant}
          canEdit={detail.canEdit}
          onClose={() => setPlantIdOpen(undefined)}
        />
      ) : null}
      {roomPlant ? (
        <PlantRooms
          onStateChange={setFormState}
          tenantId={tenantId}
          plant={roomPlant}
          canEdit={detail.canEdit}
          onClose={() => setRoomsFor(undefined)}
        />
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
      {busParent?.canEditStructure && (!bus?.deviceId || busDevice) ? (
        <MstpDialog
          onStateChange={setFormState}
          tenantId={tenantId}
          controllerId={busParent.id}
          letter={busParent.letter}
          usedLetters={busParent.mstpDevices.map((entry) => entry.letter)}
          device={busDevice}
          onClose={() => setBus(undefined)}
        />
      ) : null}
      {controllerOpen === "new" || current ? (
        <ControllerDialog
          tenantId={tenantId}
          target={
            current ? { kind: "edit", controller: current } : { kind: "new", cabinet: detail }
          }
          onClose={() => setControllerOpen(undefined)}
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
  const [initial] = useState(detail);
  const stale =
    detail.version !== initial.version || detail.iwsCode?.version !== initial.iwsCode?.version;
  const canAssign = detail.controllers.every((controller) => controller.canEditStructure);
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
            version: initial.version,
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
    if (!stale && !save.isPending && (canAssign || iwsCodeId === (initial.iwsCodeId ?? ""))) {
      save.mutate();
    }
  }

  return (
    <Dialog
      open
      title={`Schaltschrank ${detail.number}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="cabinet-form"
            variant="primary"
            disabled={
              save.isPending || stale || (!canAssign && iwsCodeId !== (initial.iwsCodeId ?? ""))
            }
          >
            Speichern
          </Button>
        </>
      }
    >
      <form id="cabinet-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {stale
            ? "Der Schaltschrank oder IWS-Code wurde inzwischen geändert. Bitte erneut öffnen."
            : (error ?? "")}
        </p>
        <Field
          label="Bezeichnung"
          required
          maxLength={40}
          value={name}
          hint={structureNameWarning(name)}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="Schrankstandort"
          value={roomNumber}
          onChange={(event) => setRoomNumber(event.target.value)}
        />
        {canAssign ? (
          <Field
            label="IWS-Code"
            hint={`Eine Änderung betrifft nur diesen Schaltschrank und ${detail.counts.objects} ${detail.counts.objects === 1 ? "Objekt" : "Objekte"}. Geräte- und Objektnamen ändern sich mit dem Code.`}
            value={iwsCodeId}
            options={[
              ...(detail.counts.objects === 0 || detail.iwsCode === null
                ? [{ value: "", label: "– kein IWS-Code –" }]
                : []),
              ...iwsOptions.map((iws) => ({ value: iws.id, label: `${iws.letter}${iws.number}` })),
            ]}
            onChange={(event) => setIwsCodeId(event.target.value)}
          />
        ) : (
          <p>
            IWS-Code{" "}
            <strong>{detail.iwsCode ? detail.iwsCode.letter + detail.iwsCode.number : "–"}</strong>{" "}
            · Die Zuordnung ist gesperrt, solange eine SPS im Schrank nicht bearbeitet werden darf.
          </p>
        )}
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
  const roomId = useId();
  const [roomNumber, setRoomNumber] = useState("");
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
            hint="Zweistellig ohne 0, z. B. 21 für Raumautomation."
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
              hint={structureNameWarning(name)}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              id={roomId}
              label="Anlagenstandort"
              hint="Raum-Nr. der Anlage, z. B. 0-221B. Bei unbekanntem Standort leer lassen."
              value={roomNumber}
              onChange={(event) => setRoomNumber(event.target.value)}
            />
            {detail.roomNumber && !roomNumber.trim() ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setRoomNumber(detail.roomNumber ?? "");
                    document.getElementById(roomId)?.focus();
                  }}
                >
                  Schrankstandort {detail.roomNumber} übernehmen
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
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
