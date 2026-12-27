import { itemCount } from "./plan-edit.ts";
import { hardwareLabel } from "../hardware-label.ts";
import type { PlanPosition } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { deviceDetailQuery, deviceListQuery } from "../../api/device-queries.ts";
import { confirmPosition, planKey, unlinkPosition } from "../../api/plan-queries.ts";
import type { PlanScope } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { buildingGroupsQuery, cabinetQuery, cabinetsQuery } from "../../api/structure-queries.ts";
import { Button, Field, SearchInput, Tag } from "../../design-system/index.ts";
import type { FormState } from "../../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../../drafts/DraftFormDialog.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import { CreateDeviceDialog } from "../controller/CreateDeviceDialog.tsx";

type Props = {
  readonly scope: PlanScope;
  readonly version: number;
  readonly position: PlanPosition;
  readonly onClose: () => void;
  readonly onStateChange: (state: FormState) => void;
  readonly stale: boolean;
};
const choose = { value: "", label: "Bitte wählen" };
function uniqueId(rows: ReadonlyArray<{ readonly id: string }> | undefined) {
  return rows?.length === 1 ? rows[0]?.id : undefined;
}

export function PlanAssignment({ scope, version, position, onClose, onStateChange, stale }: Props) {
  const { tenantId, projectId } = scope;
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const notify = useNotify();
  const [group, setGroup] = useState<string>();
  const [cabinet, setCabinet] = useState<string>();
  const [controllerId, setController] = useState("");
  const [plantId, setPlant] = useState("");
  const [deviceId, setDevice] = useState("");
  const [busId, setBus] = useState("");
  const [query, setQuery] = useState("");
  const [create, setCreate] = useState(false);
  const groups = useQuery(buildingGroupsQuery(tenantId, projectId));
  const groupId = group ?? uniqueId(groups.data) ?? "";
  const cabinets = useQuery({ ...cabinetsQuery(tenantId, groupId, projectId), enabled: !!groupId });
  const cabinetId = cabinet ?? uniqueId(cabinets.data) ?? "";
  const contents = useQuery({ ...cabinetQuery(tenantId, cabinetId), enabled: !!cabinetId });
  const controller = contents.data?.controllers.find((c) => c.id === controllerId);
  const mstp = controller?.mstpDevices.find((m) => m.id === busId);
  const plants = contents.data?.plants.filter((p) => controller?.plantIds.includes(p.id)) ?? [];
  const plant = plants.find((p) => p.id === plantId);
  const devices = useQuery({ ...deviceListQuery(tenantId, controllerId), enabled: !!controller });
  const candidates = (devices.data?.devices ?? []).filter((d) => d.plantId === plantId);
  const filtered = candidates.filter((d) =>
    [d.name, d.bmk, d.textIndividual, d.roomNumber]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const selected = filtered.find((d) => d.id === deviceId);
  const preview = useQuery({
    ...deviceDetailQuery(tenantId, controllerId, deviceId),
    enabled: !!selected,
  });
  const detail = preview.data;
  const current = !!(
    selected &&
    detail &&
    detail.device.version === selected.version &&
    !preview.isFetching &&
    !devices.isFetching
  );
  const label = [position.bmk, position.label].filter(Boolean).join(" · ");
  const forbidden = stale || !plant || !controller;
  const loading = [groups, cabinets, contents, devices, preview].some((q) => q.isLoading);
  const failed = [groups, cabinets, contents, devices, preview].some((q) => q.isError);
  const link = useMutation({
    mutationFn: async (deviceVersion: number) => {
      await verifyDraftSession(client, session.data);
      return confirmPosition(scope, {
        kind: "link",
        positionId: position.id,
        version,
        deviceId,
        deviceVersion,
        controllerId,
        plantId,
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: planKey(scope) });
      notify(
        "Feldgerät «" +
          (selected?.name ?? label) +
          "» verknüpft. Die Ausführungsdaten sind unverändert.",
        "ok",
      );
      onClose();
    },
  });
  function resetController(next: string) {
    setController(next);
    setBus("");
    setPlant("");
    setDevice("");
    setQuery("");
    link.reset();
  }
  if (create) {
    return (
      <CreateDeviceDialog
        tenantId={tenantId}
        controllerId={controllerId}
        plan={{
          scope,
          positionId: position.id,
          version,
          label: label + " · SPS " + (controller?.letter ?? ""),
          stale: forbidden,
        }}
        initialPlantId={plantId}
        mstp={mstp}
        canFillPlaceholders={devices.data?.canEdit.includes("execution-data") === true}
        onClose={onClose}
        onStateChange={onStateChange}
      />
    );
  }
  return (
    <DraftFormDialog
      title="Feldgerät zuordnen"
      wide
      dirty={false}
      saving={link.isPending}
      onStateChange={onStateChange}
      onClose={onClose}
      submit={
        deviceId ? (
          <Button
            variant="primary"
            disabled={!current || forbidden || failed || !!selected?.lockedBy || link.isPending}
            onClick={() => {
              if (detail && current) {
                link.mutate(detail.device.version);
              }
            }}
          >
            Nur verknüpfen
          </Button>
        ) : null
      }
    >
      <div className="app-form" inert={link.isPending}>
        <p>
          <Tag>Planposition</Tag> <strong>{label}</strong>
        </p>
        <div className="app-form-row">
          <Field
            label="Gebäudegruppe"
            value={groupId}
            options={[
              choose,
              ...(groups.data ?? []).map((g) => ({
                value: g.id,
                label: g.number + " · " + g.name,
              })),
            ]}
            onChange={(e) => {
              setGroup(e.target.value);
              setCabinet(undefined);
              resetController("");
            }}
          />
          {groupId ? (
            <Field
              label="Schaltschrank"
              value={cabinetId}
              options={[
                choose,
                ...(cabinets.data ?? []).map((c) => ({
                  value: c.id,
                  label: c.number + " · " + c.name,
                })),
              ]}
              onChange={(e) => {
                setCabinet(e.target.value);
                resetController("");
              }}
            />
          ) : null}
        </div>
        {groups.data?.length === 0 || cabinets.data?.length === 0 ? (
          <p>
            Dem Projekt ist noch kein Schaltschrank zugeordnet. Der Plan kann bereits bearbeitet
            werden.
          </p>
        ) : null}
        {contents.data ? (
          <div className="app-form-row">
            <Field
              label="SPS-Controller"
              value={controllerId}
              options={[
                choose,
                ...contents.data.controllers.map((c) => ({
                  value: c.id,
                  label: c.letter + " · " + (c.description || c.deviceName || "SPS"),
                })),
              ]}
              onChange={(e) => resetController(e.target.value)}
            />
            {controller ? (
              <Field
                label="Anlage"
                value={plantId}
                options={[
                  choose,
                  ...plants.map((p) => ({ value: p.id, label: p.number + " · " + p.name })),
                ]}
                onChange={(e) => {
                  setPlant(e.target.value);
                  setQuery("");
                  setDevice("");
                  link.reset();
                }}
              />
            ) : null}
          </div>
        ) : null}
        {contents.data?.controllers.length === 0 ? (
          <p>Im gewählten Schaltschrank gibt es noch keine SPS.</p>
        ) : null}
        {controller && !plants.length ? <p>Dieser SPS ist noch keine Anlage zugeordnet.</p> : null}
        {plant && controller && devices.data ? (
          <section className="plan-section">
            <h3>Bestehendes Gerät verknüpfen</h3>
            {candidates.length ? (
              <>
                {candidates.length > 8 ? (
                  <SearchInput
                    label="Feldgeräte filtern"
                    placeholder="Name, BMK oder Raum"
                    value={query}
                    onChange={(e) => {
                      setDevice("");
                      setQuery(e.target.value);
                    }}
                  />
                ) : null}
                <Field
                  label="Feldgerät"
                  value={deviceId}
                  options={[
                    choose,
                    ...filtered.map((d) => ({
                      value: d.id,
                      label: [d.name, d.bmk, d.textIndividual].filter(Boolean).join(" · "),
                    })),
                  ]}
                  onChange={(e) => {
                    setDevice(e.target.value);
                    link.reset();
                  }}
                />
                {!filtered.length ? <p>Kein Treffer für diesen Filter.</p> : null}
                {selected && detail && current ? (
                  <>
                    <p>
                      {selected.templateLabel} · Version {selected.templateVersion} ·{" "}
                      {itemCount(detail.objects.length, "Objekt")}. Das Gerät bleibt unverändert.
                    </p>
                    {selected.lockedBy ? (
                      <p role="alert">Wird bearbeitet von {selected.lockedBy.name}.</p>
                    ) : null}
                    <div className="plan-table-wrap">
                      <table className="il-table">
                        <thead>
                          <tr>
                            <th scope="col">Object Name</th>
                            <th scope="col">Beschreibung</th>
                            <th scope="col">I/O</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.objects.map((o) => (
                            <tr key={o.id}>
                              <td className="il-mono">{o.objectName}</td>
                              <td>{o.description}</td>
                              <td>{hardwareLabel(o.hwPoints) || "–"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <p>Für diese Anlage an dieser SPS sind noch keine Geräte vorhanden.</p>
            )}
            {!selected && devices.data.canEdit.includes("structure") ? (
              <>
                <h3>Neues Gerät aus Vorlage</h3>
                {controller.mstpDevices.length ? (
                  <Field
                    label="Gerätepfad"
                    value={busId}
                    options={[
                      { value: "", label: "Direkt an der SPS" },
                      ...controller.mstpDevices.map((m) => ({
                        value: m.id,
                        label: m.gaDevice + " · " + m.name,
                      })),
                    ]}
                    onChange={(e) => setBus(e.target.value)}
                  />
                ) : null}
                <Button
                  variant="accent"
                  disabled={forbidden || failed}
                  onClick={() => setCreate(true)}
                >
                  Vorlage auswählen
                </Button>
              </>
            ) : null}
          </section>
        ) : null}
        {loading ? <p role="status">Auswahl wird geladen …</p> : null}
        {failed ? (
          <p role="alert">Die Zuordnungen konnten nicht geladen werden. Bitte erneut öffnen.</p>
        ) : null}
        {stale ? <p role="alert">Der Plan wurde geändert. Bitte erneut öffnen.</p> : null}
        {link.isError ? (
          <p role="alert" className="il-field-error">
            {problemOf(link.error)?.message ?? "Verknüpfung fehlgeschlagen."}
          </p>
        ) : null}
      </div>
    </DraftFormDialog>
  );
}

/** FA-808 · Die Bestätigung bezieht sich auf den beim Öffnen sichtbaren Stand. */
export function PlanUnlink({
  scope,
  version,
  position,
  name,
  reference,
  stale,
  onClose,
  onStateChange,
}: Props & {
  readonly name: string | null;
  readonly reference: string;
}) {
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const notify = useNotify();
  const unlink = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(client, session.data);
      return unlinkPosition(scope, version, position.id);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: planKey(scope) });
      notify(
        "Verknüpfung von Position " + reference + " gelöst. Das Feldgerät bleibt erhalten.",
        "ok",
      );
      onClose();
    },
    onError: async (error) => {
      if (problemOf(error)?.status === 409) {
        await client.invalidateQueries({ queryKey: planKey(scope) });
      }
    },
  });
  return (
    <DraftFormDialog
      title="Verknüpfung lösen?"
      dirty={false}
      saving={unlink.isPending}
      onStateChange={onStateChange}
      onClose={onClose}
      submit={
        <Button
          variant="danger"
          disabled={stale || unlink.isPending}
          onClick={() => unlink.mutate()}
        >
          Nur Verknüpfung lösen
        </Button>
      }
    >
      <div className="app-form">
        <strong>
          Position {reference} · {position.bmk || position.label}
        </strong>
        {name ? (
          <span className="plan-code">{name}</span>
        ) : (
          <p>Das Gerät ist im Projekt nicht mehr verfügbar.</p>
        )}
        <p>
          Die Position kann danach neu zugeordnet werden. Feldgerät und BACnet-Objekte bleiben
          unverändert. Die Korrektur wird protokolliert.
        </p>
        {stale ? (
          <p role="alert">Der Plan wurde geändert. Bitte den aktuellen Stand prüfen.</p>
        ) : unlink.isError ? (
          <p role="alert">
            {problemOf(unlink.error)?.message ?? "Verknüpfung konnte nicht gelöst werden."}
          </p>
        ) : null}
      </div>
    </DraftFormDialog>
  );
}
