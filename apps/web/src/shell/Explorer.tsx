import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import {
  buildingGroupsQuery,
  cabinetQuery,
  cabinetsQuery,
  countLabel,
  projectsQuery,
} from "../api/structure-queries.ts";
import {
  EmptyState,
  Field,
  PanelHeader,
  SearchInput,
  Tree,
  TreeNode,
} from "../design-system/index.ts";
import { LoadError } from "../feedback/LoadError.tsx";

const ALL = "";

type Props = { readonly tenantId: string; readonly onNavigate?: () => void };

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

function matches(filter: string, ...values: ReadonlyArray<string>): boolean {
  const needle = filter.trim().toLowerCase();
  return needle === "" || values.some((value) => value.toLowerCase().includes(needle));
}

/**
 * Anlagen-Explorer (FA-551): Gebäudegruppe → Schaltschrank → Controller → Anlage mit Zählern. Schaltschränke und
 * Controller werden erst beim Aufklappen geladen, damit 4'000 Schränke den Start nicht bremsen. Der Projektfilter
 * zeigt nur die Schaltschränke eines Projekts (FA-302).
 */
export function Explorer({ tenantId, onNavigate }: Props) {
  const [projectId, setProjectId] = useState(ALL);
  const [filter, setFilter] = useState("");
  const { group, cabinet, controller } = useParams({ strict: false });
  const path =
    group && cabinet && controller
      ? [group, group + " " + cabinet, group + " " + cabinet + ":" + controller.charAt(0) + "AA"]
      : [];
  const current = path.length ? path.at(-1) + ":" + controller : undefined;
  const [expandedPath, setExpandedPath] = useState(current);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(path));
  // Auch ein Direkteinstieg oder Link aus der Schrankübersicht öffnet den vollständigen Pfad.
  if (expandedPath !== current) {
    setExpandedPath(current);
    if (current) {
      setOpen(new Set([...open, ...path]));
    }
  }
  const project = projectId === ALL ? undefined : projectId;
  const groups = useQuery(buildingGroupsQuery(tenantId, project));
  const projects = useQuery(projectsQuery(tenantId));
  const toggle = (id: string) => setOpen((current) => toggled(current, id));

  const visible = (groups.data ?? []).filter((group) =>
    matches(filter, String(group.number).padStart(3, "0"), group.name),
  );

  return (
    <>
      <PanelHeader label="Anlagen-Explorer" />
      <div className="app-panel-search app-form">
        <Field
          label="Projekt"
          value={projectId}
          options={[
            { value: ALL, label: "Alle Schaltschränke" },
            ...(projects.data ?? [])
              .filter((entry) => entry.status === "open")
              .map((entry) => ({ value: entry.id, label: entry.name })),
          ]}
          onChange={(event) => setProjectId(event.target.value)}
        />
        <SearchInput
          placeholder="Gruppe, z. B. 228 …"
          label="Gebäudegruppen filtern"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      {groups.isError ? (
        <LoadError error={groups.error} onRetry={() => void groups.refetch()} />
      ) : visible.length === 0 ? (
        <EmptyState
          title={groups.isPending ? "Wird geladen …" : "Keine Gebäudegruppen"}
          text={
            groups.isPending
              ? ""
              : filter === ""
                ? "Die Struktur erscheint nach dem Import der Anlagedatenbank."
                : "Kein Treffer für diesen Filter."
          }
        />
      ) : (
        <Tree label="Anlagen">
          {visible.map((group) => (
            <GroupNode
              key={group.id}
              tenantId={tenantId}
              projectId={project}
              group={group}
              open={open}
              onToggle={toggle}
              onNavigate={onNavigate}
            />
          ))}
        </Tree>
      )}
    </>
  );
}

type GroupProps = {
  readonly tenantId: string;
  readonly projectId: string | undefined;
  readonly group: {
    readonly id: string;
    readonly number: number;
    readonly name: string;
    readonly counts: { readonly fieldDevices: number; readonly objects: number };
  };
  readonly open: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
  readonly onNavigate: (() => void) | undefined;
};

function GroupNode({ tenantId, projectId, group, open, onToggle, onNavigate }: GroupProps) {
  const groupKey = String(group.number).padStart(3, "0");
  const expanded = open.has(groupKey);
  const cabinets = useQuery({ ...cabinetsQuery(tenantId, group.id, projectId), enabled: expanded });
  return (
    <>
      <TreeNode
        kind="building"
        code={String(group.number).padStart(3, "0")}
        name={group.name}
        count={countLabel(group.counts)}
        open={expanded}
        onClick={() => onToggle(groupKey)}
      />
      {expanded && cabinets.data === undefined ? (
        <TreeNode
          kind="system"
          name={cabinets.isError ? "Schaltschränke konnten nicht geladen werden" : "Wird geladen …"}
        />
      ) : null}
      {expanded
        ? (cabinets.data ?? []).map((cabinet) => (
            <CabinetNode
              key={cabinet.id}
              tenantId={tenantId}
              cabinet={cabinet}
              groupNumber={group.number}
              open={open}
              onToggle={onToggle}
              onNavigate={onNavigate}
            />
          ))
        : null}
    </>
  );
}

type CabinetProps = {
  readonly tenantId: string;
  readonly groupNumber: number;
  readonly cabinet: {
    readonly id: string;
    readonly number: string;
    readonly name: string;
    readonly counts: { readonly fieldDevices: number; readonly objects: number };
  };
  readonly open: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
  readonly onNavigate: (() => void) | undefined;
};

function CabinetNode({ tenantId, groupNumber, cabinet, open, onToggle, onNavigate }: CabinetProps) {
  const expanded = open.has(cabinet.number);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const route = useParams({ strict: false });
  const activePlant = useRouterState({ select: (state) => state.location.search.plantId });
  const detail = useQuery({ ...cabinetQuery(tenantId, cabinet.id), enabled: expanded });
  const cabinetPath = `/m/${tenantId}/schraenke/${cabinet.id}`;
  const shortNumber = cabinet.number.slice(4);
  return (
    <>
      <TreeNode
        kind="cabinet"
        code={shortNumber}
        name={cabinet.name}
        count={countLabel(cabinet.counts)}
        open={expanded}
        selected={pathname === cabinetPath}
        onToggle={() => onToggle(cabinet.number)}
        onClick={() => {
          if (!expanded) {
            onToggle(cabinet.number);
          }
          void navigate({
            to: "/m/$tenantId/schraenke/$cabinetId",
            params: { tenantId, cabinetId: cabinet.id },
          });
          onNavigate?.();
        }}
      />
      {expanded
        ? (detail.data?.controllers ?? []).map((controller) => {
            const key = cabinet.number + ":" + controller.letter + "AA";
            const controllerOpen = open.has(key);
            const counts = new Map(
              controller.plantCounts.map((entry) => [entry.plantId, entry.direct]),
            );
            const plants = (detail.data?.plants ?? []).flatMap((plant) => {
              const own = counts.get(plant.id);
              return own ? [{ ...plant, counts: own }] : [];
            });
            const group = String(groupNumber).padStart(3, "0");
            const activeGa =
              route.group === group && route.cabinet === shortNumber ? route.controller : undefined;
            const active = activeGa === controller.letter + "AA";
            return (
              <ControllerNodes
                key={controller.id}
                label={
                  controller.description === ""
                    ? `Controller ${controller.letter}`
                    : controller.description
                }
                letter={controller.letter}
                bus={controller.mstpDevices.map((row) => ({
                  ...row,
                  active: activeGa === row.gaDevice,
                }))}
                count={countLabel(controller.counts)}
                open={controllerOpen}
                plants={plants}
                active={active}
                activePlant={activePlant}
                onToggle={() => onToggle(key)}
                onClick={(plantId, gaDevice) => {
                  if (!controllerOpen) {
                    onToggle(key);
                  }
                  void navigate({
                    to: "/m/$tenantId/anlagen/$group/$cabinet/$controller",
                    search: plantId ? { plantId } : {},
                    params: {
                      tenantId,
                      group,
                      cabinet: shortNumber,
                      controller: gaDevice ?? `${controller.letter}AA`,
                    },
                  });
                  onNavigate?.();
                }}
              />
            );
          })
        : null}
    </>
  );
}

type ControllerNodesProps = {
  readonly label: string;
  readonly letter: string;
  readonly count: string;
  readonly open: boolean;
  readonly plants: ReadonlyArray<{
    readonly id: string;
    readonly code: number;
    readonly name: string;
    readonly counts: { readonly fieldDevices: number; readonly objects: number };
  }>;
  readonly active: boolean;
  readonly activePlant: string | undefined;
  readonly bus: ReadonlyArray<{
    id: string;
    name: string;
    gaDevice: string;
    counts: { fieldDevices: number; objects: number };
    active: boolean;
  }>;
  readonly onClick: (plantId?: string, gaDevice?: string) => void;
  readonly onToggle: () => void;
};

function ControllerNodes({
  label,
  letter,
  count,
  open,
  plants,
  bus,
  active,
  activePlant,
  onClick,
  onToggle,
}: ControllerNodesProps) {
  return (
    <>
      <TreeNode
        kind="sps"
        code={`${letter}AA`}
        name={label}
        count={count}
        open={open}
        selected={active && !activePlant}
        onClick={() => onClick()}
        onToggle={onToggle}
      />
      {open
        ? bus.map((device) => (
            <TreeNode
              key={device.id}
              kind="system"
              code={device.gaDevice}
              name={device.name || "MS/TP-Gerät"}
              selected={device.active}
              onClick={() => onClick(undefined, device.gaDevice)}
              count={countLabel(device.counts)}
            />
          ))
        : null}
      {open
        ? plants.map((plant) => (
            <TreeNode
              key={plant.id}
              kind="system"
              code={String(plant.code)}
              name={plant.name}
              selected={active && activePlant === plant.id}
              onClick={() => onClick(plant.id)}
              count={countLabel(plant.counts)}
            />
          ))
        : null}
    </>
  );
}
