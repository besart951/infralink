import { controllerGaDevice } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  buildingGroupsQuery,
  cabinetQuery,
  cabinetsQuery,
  countLabel,
  explorerSearchQuery,
  projectsQuery,
} from "../api/structure-queries.ts";
import {
  Button,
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
      ? [
          group,
          group + " " + cabinet,
          group + " " + cabinet + ":" + controllerGaDevice(controller.charAt(0)),
        ]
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
  // Filtertreffer öffnen nur auf ausdrückliche Auswahl. Sonst würde jedes
  // Zeichen die Detailabfragen zuvor geöffneter Schränke erneut starten.
  const [searchOpen, setSearchOpen] = useState<ReadonlySet<string>>(() => new Set());
  const term = filter.trim();
  const toggle = (id: string) =>
    (term ? setSearchOpen : setOpen)((current) => toggled(current, id));
  const visible = (groups.data ?? []).filter((group) =>
    matches(
      term,
      String(group.number).padStart(3, "0"),
      group.name,
      group.sector ?? "",
      ...group.iwsCodes.flatMap((iws) => [
        iws.letter + iws.number,
        iws.letter + String(iws.number).padStart(3, "0"),
      ]),
    ),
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
          onChange={(event) => {
            setProjectId(event.target.value);
            setSearchOpen(new Set());
          }}
        />
        <SearchInput
          placeholder="Gruppe, Schrank, IWS, GA, IP …"
          label="Gruppe, Schrank, IWS, GA-Gerät oder IP suchen"
          maxLength={200}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filter && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              setFilter("");
            }
          }}
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setSearchOpen(new Set());
          }}
        />
      </div>
      {term ? (
        <ExplorerResults
          key={JSON.stringify([project, term])}
          term={term}
          tenantId={tenantId}
          projectId={project}
          hasGroups={visible.length > 0}
          onNavigate={onNavigate}
        />
      ) : null}
      {groups.isError ? (
        <LoadError error={groups.error} onRetry={() => void groups.refetch()} />
      ) : visible.length === 0 && term ? null : visible.length === 0 ? (
        <EmptyState
          title={groups.isPending ? "Wird geladen …" : "Keine Gebäudegruppen"}
          text={
            groups.isPending ? "" : "Die Struktur erscheint nach dem Import der Anlagedatenbank."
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
              open={term ? searchOpen : open}
              onToggle={toggle}
              onNavigate={onNavigate}
            />
          ))}
        </Tree>
      )}
    </>
  );
}

/** FA-302, FA-551. Ein neuer Projekt- oder Suchbegriff entfernt die alten Links sofort.
 * Native Links lassen sich mit Tab erreichen und in einem neuen Tab öffnen. */
function ExplorerResults({
  tenantId,
  term,
  projectId,
  hasGroups,
  onNavigate,
}: {
  readonly tenantId: string;
  readonly term: string;
  readonly projectId: string | undefined;
  readonly hasGroups: boolean;
  readonly onNavigate: (() => void) | undefined;
}) {
  const [ready, setReady] = useState(false);
  const [pages, setPages] = useState([0]);
  const offset = pages.at(-1) ?? 0;
  const nextFocus = useRef(false);
  const first = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 200);
    return () => clearTimeout(timer);
  }, []);
  const result = useQuery({
    ...explorerSearchQuery(tenantId, term, projectId, offset),
    enabled: ready,
  });
  const data = result.data;
  useEffect(() => {
    if (data && nextFocus.current) {
      first.current?.focus();
      nextFocus.current = false;
    }
  }, [data]);
  if (result.isError) {
    return <LoadError error={result.error} onRetry={() => void result.refetch()} />;
  }
  if (!ready || !data) {
    return (
      <p role="status" className="il-td-meta app-panel-search">
        Suche läuft …
      </p>
    );
  }
  if (!data.total && !offset) {
    return hasGroups ? null : (
      <EmptyState title="Keine Treffer" text="Suchbegriff oder Projekt ändern." />
    );
  }
  const end = offset + data.entries.length;
  return (
    <nav className="app-explorer-results" aria-label="Suchtreffer">
      <p role="status" className="il-td-meta">
        {data.entries.length ? `${offset + 1}–${end} von ${data.total}` : "Keine weiteren Treffer"}
      </p>
      <ul>
        {data.entries.map((row, index) => {
          const path = (
            <span className="il-td-meta">
              {row.groupName} ·{" "}
              <span className="il-mono">
                {row.number}
                {row.iws ? " · " + row.iws : ""}
              </span>
            </span>
          );
          const label = row.gaDevice ? (
            <>
              <span className="il-mono">{row.gaDevice}</span> {row.description}
            </>
          ) : (
            row.cabinetName
          );
          return (
            <li key={row.cabinetId + ":" + row.gaDevice}>
              {row.gaDevice && row.canOpenObjectLists ? (
                <Link
                  ref={index === 0 ? first : undefined}
                  onClick={onNavigate}
                  to="/m/$tenantId/anlagen/$group/$cabinet/$controller"
                  params={{
                    tenantId,
                    group: row.number.slice(0, 3),
                    cabinet: row.number.slice(4),
                    controller: row.gaDevice,
                  }}
                  search={{}}
                >
                  <strong>{label}</strong>
                  {path}
                  <span>{row.cabinetName}</span>
                  {row.deviceName ? <span className="il-mono">{row.deviceName}</span> : null}
                  {row.ipAddress ? <span className="il-mono">{row.ipAddress}</span> : null}
                </Link>
              ) : (
                <Link
                  ref={index === 0 ? first : undefined}
                  onClick={onNavigate}
                  to="/m/$tenantId/schraenke/$cabinetId"
                  params={{ tenantId, cabinetId: row.cabinetId }}
                >
                  <strong>{label}</strong>
                  {path}
                  {row.gaDevice ? (
                    <>
                      {row.deviceName ? <span className="il-mono">{row.deviceName}</span> : null}
                      {row.ipAddress ? <span className="il-mono">{row.ipAddress}</span> : null}
                      <span>Zum Schaltschrank · {row.cabinetName}</span>
                    </>
                  ) : null}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {offset > 0 || end < data.total ? (
        <div className="app-pager">
          <Button
            size="sm"
            disabled={offset === 0}
            onClick={() => {
              nextFocus.current = true;
              setPages(pages.slice(0, -1));
            }}
          >
            Zurück
          </Button>
          <Button
            size="sm"
            disabled={end >= data.total}
            onClick={() => {
              nextFocus.current = true;
              setPages([...pages, end]);
            }}
          >
            Weiter
          </Button>
        </div>
      ) : null}
    </nav>
  );
}

type GroupProps = {
  readonly tenantId: string;
  readonly projectId: string | undefined;
  readonly group: {
    readonly id: string;
    readonly number: number;
    readonly name: string;
    readonly sector: string | null;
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
        code={group.name === "Gebäudegruppe " + groupKey ? undefined : groupKey}
        name={group.sector ? `${group.name} · Sektor ${group.sector}` : group.name}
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
  const openCabinet = () => {
    void navigate({
      to: "/m/$tenantId/schraenke/$cabinetId",
      params: { tenantId, cabinetId: cabinet.id },
    });
    onNavigate?.();
  };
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
          openCabinet();
        }}
      />
      {expanded
        ? (detail.data?.controllers ?? []).map((controller) => {
            const direct = controllerGaDevice(controller.letter);
            const key = cabinet.number + ":" + direct;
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
            const active = activeGa === direct;
            return (
              <ControllerNodes
                key={controller.id}
                label={
                  controller.description === "" || controller.description === cabinet.name
                    ? `Controller ${direct}`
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
                  if (!detail.data?.canOpenObjectLists) {
                    openCabinet();
                    return;
                  }
                  void navigate({
                    to: "/m/$tenantId/anlagen/$group/$cabinet/$controller",
                    search: plantId ? { plantId } : {},
                    params: {
                      tenantId,
                      group,
                      cabinet: shortNumber,
                      controller: gaDevice ?? direct,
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
        code={controllerGaDevice(letter)}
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
