import { canEditMasterData, isOneOf } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import {
  buildingGroupsQuery,
  countLabel,
  iwsCodesQuery,
  structureKey,
} from "../api/structure-queries.ts";
import { useMember } from "../api/use-member.ts";
import { Button, Dialog, EmptyState, Field, PanelHeader, Tag } from "../design-system/index.ts";
import { mergeSelection } from "../drafts/merge-selection.ts";
import { useListDraft } from "../drafts/use-list-draft.ts";
import { useNotify } from "../feedback/toaster.tsx";
import { ConflictCell } from "./controller/ConflictCell.tsx";
import { LoadError } from "../feedback/LoadError.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";
import { chosenIws, IwsDirectory, IwsSelection } from "./IwsCodes.tsx";
import { PlantLocationField } from "./PlantLocationField.tsx";
import { PlantDatabaseImport } from "./PlantDatabaseImport.tsx";

const CABINET_KINDS = ["standard", "media", "no-schema"] as const;
type CabinetKind = (typeof CABINET_KINDS)[number];

/** Schrankarten nach Nummerierungskatalog Elektro 2023, Kapitel 2.3.1 und 3.1. */
function cabinetKindLabel(kind: CabinetKind): string {
  switch (kind) {
    case "standard":
      return "Schaltschrank mit erster Anlage";
    case "media":
      return "Medienschrank 6500";
    case "no-schema":
      return "Ohne Elektroschema (0000 00)";
    default:
      return kind satisfies never;
  }
}
const route = getRouteApi("/m/$tenantId/struktur");

function message(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

type Group = NonNullable<ReturnType<typeof useGroups>["data"]>[number];

function useGroups(tenantId: string) {
  return useQuery(buildingGroupsQuery(tenantId));
}

/**
 * Stammdaten der Struktur (FA-201 bis FA-203): Gebäudegruppen mit IWS-Codes, neue Schaltschränke und der Import der
 * Anlagedatenbank. Pflegen darf nur der Bauherr; andere sehen die Gruppen ihrer Projekte.
 */
export function StructurePage() {
  const { tenantId } = route.useParams();
  const member = useMember(tenantId);
  const groups = useGroups(tenantId);
  const iwsCodes = useQuery(iwsCodesQuery(tenantId));
  const owner = member !== undefined && canEditMasterData(member);
  const [groupDialog, setGroupDialog] = useState<Group | "new">();
  const [cabinetOpen, setCabinetOpen] = useState(false);

  return (
    <section className="app-view" aria-labelledby="structure-title">
      <title>Struktur · InfraLink</title>
      <PanelHeader
        title={<span id="structure-title">Struktur</span>}
        actions={
          owner ? (
            <div className="app-actions">
              <Button
                icon="plus"
                onClick={() => setCabinetOpen(true)}
                disabled={(groups.data ?? []).length === 0}
              >
                Schaltschrank
              </Button>
            </div>
          ) : null
        }
      />

      <div className="app-section-head">
        <h2 className="il-panel-label">Gebäudegruppen</h2>
        {owner ? (
          <Button icon="plus" onClick={() => setGroupDialog("new")}>
            Gebäudegruppe
          </Button>
        ) : null}
      </div>
      {groups.isError ? (
        <LoadError error={groups.error} onRetry={() => void groups.refetch()} />
      ) : (groups.data ?? []).length === 0 ? (
        <EmptyState
          title={groups.isPending ? "Wird geladen …" : "Keine Gebäudegruppen"}
          text={
            groups.isPending
              ? ""
              : "Importieren Sie die Anlagedatenbank oder legen Sie eine Gruppe an."
          }
        />
      ) : (
        <TableScroll label="Gebäudegruppen">
          <table className="il-table app-table">
            <thead>
              <tr>
                <th scope="col">Gruppe</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Sektor</th>
                <th scope="col">IWS-Codes</th>
                <th scope="col">Schaltschränke</th>
                <th scope="col">Inhalt</th>
                {owner ? (
                  <th scope="col">
                    <span className="il-visually-hidden">Aktionen</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {(groups.data ?? []).map((group) => (
                <tr key={group.id}>
                  <td className="il-mono">{String(group.number).padStart(3, "0")}</td>
                  <td className="il-td-name">{group.name}</td>
                  <td>{group.sector ?? "–"}</td>
                  <td>
                    {group.iwsCodes.length === 0
                      ? "–"
                      : group.iwsCodes.map((iws) => (
                          <Tag key={iws.id} variant="code">
                            {iws.letter}
                            {iws.number}
                          </Tag>
                        ))}
                  </td>
                  <td>{group.cabinetCount}</td>
                  <td>{countLabel(group.counts)}</td>
                  {owner ? (
                    <td>
                      <Button size="sm" variant="ghost" onClick={() => setGroupDialog(group)}>
                        Bearbeiten
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      {iwsCodes.isError ? (
        <LoadError error={iwsCodes.error} onRetry={() => void iwsCodes.refetch()} />
      ) : (
        <IwsDirectory tenantId={tenantId} codes={iwsCodes.data ?? []} owner={owner} />
      )}

      {owner ? <PlantDatabaseImport tenantId={tenantId} /> : null}

      {groupDialog === undefined ? null : (
        <GroupDialog
          tenantId={tenantId}
          group={groupDialog === "new" ? undefined : groupDialog}
          live={
            groupDialog === "new"
              ? undefined
              : groups.data?.find((entry) => entry.id === groupDialog.id)
          }
          iwsCodes={iwsCodes.data ?? []}
          onClose={() => setGroupDialog(undefined)}
        />
      )}
      {cabinetOpen ? (
        <NewCabinetDialog
          tenantId={tenantId}
          groups={groups.data ?? []}
          onClose={() => setCabinetOpen(false)}
        />
      ) : null}
    </section>
  );
}

type GroupDialogProps = {
  readonly tenantId: string;
  readonly group: Group | undefined;
  readonly live: Group | undefined;
  readonly iwsCodes: ReadonlyArray<{
    readonly id: string;
    readonly letter: string;
    readonly number: number;
  }>;
  readonly onClose: () => void;
};

/** Gebäudegruppe anlegen oder ändern, IWS-Codes n:m zuordnen (FA-201). */
function GroupDialog({ tenantId, group, live, iwsCodes, onClose }: GroupDialogProps) {
  const [initial, setInitial] = useState(group);
  const externalLinks =
    initial &&
    (!live ||
      initial.iwsCodes.length !== live.iwsCodes.length ||
      initial.iwsCodes.some(
        (code) =>
          !live.iwsCodes.some(
            (item) =>
              item.id === code.id && item.letter === code.letter && item.number === code.number,
          ),
      ));
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [number, setNumber] = useState(group === undefined ? "" : String(group.number));
  const id = group?.id ?? "new";
  const draft = useListDraft<"name" | "sector">();
  const current = live ?? group;
  const row = {
    name: current?.name ?? "",
    sector: current?.sector ?? "",
    version: current?.version ?? 0,
  };
  const name = draft.value(id, row, "name");
  const sector = draft.value(id, row, "sector");
  const conflicts = (
    [
      ["name", "Bezeichnung"],
      ["sector", "Sektor"],
    ] as const
  ).filter(([key]) => draft.isConflict(id, row, key) && draft.value(id, row, key) !== row[key]);
  const stale = externalLinks || conflicts.length > 0;
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    new Set(group?.iwsCodes.map((iws) => iws.id) ?? []),
  );
  const [error, setError] = useState<string>();

  const save = useMutation({
    mutationFn: async () => {
      const header = tenantHeader(tenantId);
      const sectorValue = sector.trim() === "" ? null : sector.trim();
      // Gruppe und IWS-Codes in einem Aufruf: scheitert die Zuordnung, bleibt nichts halb gespeichert.
      const iwsCodeIds = [...selected];
      return group === undefined
        ? unwrap(
            await api.POST("/building-groups", {
              params: { header },
              body: { number: Number(number), name: name.trim(), sector: sectorValue, iwsCodeIds },
            }),
          )
        : unwrap(
            await api.PATCH("/building-groups/{id}", {
              params: { path: { id: group.id }, header },
              body: { name: name.trim(), sector: sectorValue, iwsCodeIds, version: row.version },
            }),
          );
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Gebäudegruppe ${saved.number} gespeichert`, "ok");
      onClose();
    },
    onError: (failure) => {
      setError(message(failure));
      if (problemOf(failure)?.code === "VERSION_CONFLICT") {
        void queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stale && !save.isPending) {
      save.mutate();
    }
  }

  return (
    <Dialog
      open
      title={group === undefined ? "Gebäudegruppe anlegen" : `Gebäudegruppe ${group.number}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="group-form"
            variant="primary"
            disabled={save.isPending || stale}
          >
            Speichern
          </Button>
        </>
      }
    >
      <form id="group-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {stale
            ? "Die Gebäudegruppe wurde inzwischen geändert. Bitte die Änderungen abgleichen."
            : (error ?? "")}
        </p>
        {conflicts.map(([key, label]) => (
          <div key={key} className="app-field-conflict">
            <strong>{label}</strong>
            <ConflictCell
              label={label}
              mine={draft.value(id, row, key)}
              theirs={row[key]}
              onKeepMine={() => draft.keepMine(id, row, key)}
              onTakeTheirs={() => draft.takeTheirs(id, key)}
              onResolved={() => {
                setError(undefined);
                document
                  .getElementById("group-form")
                  ?.querySelector<HTMLInputElement>(`input[name="${key}"]`)
                  ?.focus();
              }}
            />
          </div>
        ))}
        {initial && live && externalLinks ? (
          <div>
            <p>
              Aktuelle IWS-Codes der Gruppe ·{" "}
              {live.iwsCodes.length ? (
                <span className="il-mono">
                  {live.iwsCodes.map((code) => code.letter + code.number).join(", ")}
                </span>
              ) : (
                "keine"
              )}
            </p>
            <Button
              onClick={() => {
                setSelected(
                  mergeSelection(
                    initial.iwsCodes.map((code) => code.id),
                    selected,
                    live.iwsCodes.map((code) => code.id),
                  ),
                );
                setInitial(live);
                setError(undefined);
              }}
            >
              Zuordnungen abgleichen
            </Button>
          </div>
        ) : null}
        {group === undefined ? (
          <Field
            label="Nummer"
            hint="001–999, z. B. 228."
            inputMode="numeric"
            maxLength={3}
            mono
            required
            value={number}
            onChange={(event) => setNumber(event.target.value)}
          />
        ) : null}
        <Field
          label="Bezeichnung"
          required
          value={name}
          name="name"
          onChange={(event) => draft.set(id, row, "name", event.target.value)}
        />
        <Field
          label="Sektor"
          name="sector"
          value={sector}
          onChange={(event) => draft.set(id, row, "sector", event.target.value)}
        />
        {iwsCodes.length === 0 ? null : (
          <IwsSelection codes={iwsCodes} selected={selected} onChange={setSelected} />
        )}
      </form>
    </Dialog>
  );
}

type NewCabinetProps = {
  readonly tenantId: string;
  readonly groups: ReadonlyArray<Group>;
  readonly onClose: () => void;
};

/**
 * Neuer Schaltschrank (FA-203) mit Progressive Disclosure: Gebäudegruppe → Art → Anlageart → vorgeschlagene
 * Nummer → Bezeichnung, Raum und IWS-Code (nur Codes der gewählten Gruppe).
 */
function NewCabinetDialog({ tenantId, groups, onClose }: NewCabinetProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const navigate = useNavigate();
  const [groupId, setGroupId] = useState("");
  const [kind, setKind] = useState<CabinetKind>("standard");
  const [plantType, setPlantType] = useState("");
  const [name, setName] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [plantRoomNumber, setPlantRoomNumber] = useState("");
  const [iwsCodeId, setIwsCodeId] = useState<string | null>();
  const [error, setError] = useState<string>();
  const group = groups.find((entry) => entry.id === groupId);
  const typeValid = /^[1-9][1-9]$/.test(plantType);
  const suggestion = useQuery({
    queryKey: [...structureKey(tenantId), "suggestion", groupId, plantType],
    enabled: group !== undefined && kind === "standard" && typeValid,
    queryFn: async () =>
      unwrap(
        await api.GET("/building-groups/{id}/suggestions", {
          params: {
            path: { id: groupId },
            header: tenantHeader(tenantId),
            query: { plantType: Number(plantType) },
          },
        }),
      ),
  });
  const numberKnown = kind !== "standard" || suggestion.data !== undefined;
  const iwsOptions = group?.iwsCodes ?? [];
  const selectedIws = chosenIws(iwsOptions, iwsCodeId);

  const create = useMutation({
    mutationFn: async () => {
      const shared = {
        name: name.trim(),
        roomNumber: roomNumber.trim() === "" ? null : roomNumber.trim(),
        iwsCodeId: selectedIws ?? null,
      };
      return unwrap(
        await api.POST("/building-groups/{id}/cabinets", {
          params: { path: { id: groupId }, header: tenantHeader(tenantId) },
          body:
            kind === "standard"
              ? {
                  kind,
                  firstPlant: suggestion.data?.plantCode,
                  plantRoomNumber: plantRoomNumber.trim() || null,
                  ...shared,
                }
              : kind === "media"
                ? { kind, plantRoomNumber: plantRoomNumber.trim() || null, ...shared }
                : { kind, ...shared },
        }),
      );
    },
    onSuccess: async (cabinet) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Schaltschrank ${cabinet.number} angelegt (provisorisch)`, "ok");
      onClose();
      await navigate({
        to: "/m/$tenantId/schraenke/$cabinetId",
        params: { tenantId, cabinetId: cabinet.id },
      });
    },
    onError: (failure) => setError(message(failure)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedIws !== undefined && numberKnown && name.trim() && !create.isPending) {
      create.mutate();
    }
  }

  return (
    <Dialog
      open
      title="Schaltschrank anlegen"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="new-cabinet-form"
            variant="primary"
            disabled={
              selectedIws === undefined || !numberKnown || name.trim() === "" || create.isPending
            }
          >
            Anlegen
          </Button>
        </>
      }
    >
      <form id="new-cabinet-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Gebäudegruppe"
          required
          value={groupId}
          options={[
            { value: "", label: "– wählen –" },
            ...groups.map((entry) => ({
              value: entry.id,
              label: `${String(entry.number).padStart(3, "0")} ${entry.name}`,
            })),
          ]}
          onChange={(event) => {
            setGroupId(event.target.value);
            setIwsCodeId(undefined);
          }}
        />
        {group === undefined ? null : (
          <Field
            label="Art"
            value={kind}
            options={CABINET_KINDS.map((value) => ({ value, label: cabinetKindLabel(value) }))}
            hint={
              kind === "no-schema"
                ? "Für Anlagen ohne Elektroschema im Archiv FZAG, z. B. IV-WC über GMS. Einer pro Gebäudegruppe."
                : undefined
            }
            onChange={(event) => {
              const value = event.target.value;
              setKind(isOneOf(CABINET_KINDS, value) ? value : "standard");
            }}
          />
        )}
        {group !== undefined && kind === "standard" ? (
          <Field
            label="Anlageart der ersten Anlage"
            hint="Zweistellig ohne 0, z. B. 11 für Lüftung."
            inputMode="numeric"
            maxLength={2}
            mono
            required
            value={plantType}
            error={
              suggestion.isError
                ? message(suggestion.error)
                : plantType !== "" && !typeValid
                  ? "Zwei Ziffern 1–9, z. B. 11."
                  : undefined
            }
            onChange={(event) => setPlantType(event.target.value)}
          />
        ) : null}
        {group !== undefined && numberKnown ? (
          <>
            <output className="app-preview il-mono" aria-live="polite">
              {kind === "standard"
                ? suggestion.data?.cabinetNumber
                : kind === "media"
                  ? `${String(group.number).padStart(3, "0")} 6500.xx (nächster Zusatz, Anlage 6500)`
                  : `${String(group.number).padStart(3, "0")} 0000 00`}
            </output>
            <Field
              label="Bezeichnung"
              required
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              label="Schrankstandort"
              mono
              hint="Raum-Nr. des Schaltschranks, z. B. 1-125 oder 8-Dach."
              value={roomNumber}
              onChange={(event) => setRoomNumber(event.target.value)}
            />
            {kind !== "no-schema" ? (
              <PlantLocationField
                cabinetLocation={roomNumber}
                value={plantRoomNumber}
                onChange={setPlantRoomNumber}
              />
            ) : null}
            <Field
              label="IWS-Code"
              hint={
                iwsOptions.length === 0
                  ? "Der Gruppe ist noch kein IWS-Code zugeordnet."
                  : iwsOptions.length > 1
                    ? "Mehrere Codes sind zugeordnet. Den Code für Geräte- und Objektnamen ausdrücklich wählen."
                    : undefined
              }
              required={iwsOptions.length > 1}
              value={selectedIws === null ? "none" : (selectedIws ?? "")}
              options={[
                ...(selectedIws === undefined ? [{ value: "", label: "– IWS-Code wählen –" }] : []),
                { value: "none", label: "– kein IWS-Code –" },
                ...iwsOptions.map((iws) => ({
                  value: iws.id,
                  label: `${iws.letter}${iws.number}`,
                })),
              ]}
              onChange={(event) =>
                setIwsCodeId(event.target.value === "none" ? null : event.target.value || undefined)
              }
            />
          </>
        ) : null}
      </form>
    </Dialog>
  );
}
