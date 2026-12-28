import { canManageProjects } from "@infralink/domain";
import type { ProjectPhase } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useState } from "react";
import { catalogVersionsQuery } from "../api/catalog-queries.ts";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import {
  buildingGroupsQuery,
  cabinetsQuery,
  projectsQuery,
  structureKey,
} from "../api/structure-queries.ts";
import { useMember } from "../api/use-member.ts";
import { Button, Dialog, EmptyState, Field, PanelHeader, Tag } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";
import { LoadError } from "../feedback/LoadError.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";
import { B5ImportDialog } from "./imports/B5ImportDialog.tsx";
import { ProjectTemplatesDialog } from "./project-templates/ProjectTemplatesDialog.tsx";

const route = getRouteApi("/m/$tenantId/projekte");

const PHASE_LABEL: Readonly<Record<ProjectPhase, string>> = {
  "phase-3": "Phase 3 (Planung)",
  "phase-5": "Phase 5 (Ausführung)",
};

function message(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

type Project = NonNullable<ReturnType<typeof useProjects>["data"]>[number];

function useProjects(tenantId: string) {
  return useQuery(projectsQuery(tenantId));
}

function formatDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

/**
 * Projekte mit Zeitraum, Phase und Schaltschränken (FA-301 bis FA-304). Ein Schaltschrank liegt höchstens in einem
 * aktiven Projekt; Abschliessen gibt ihn frei.
 */
export function ProjectsPage() {
  const { tenantId } = route.useParams();
  const member = useMember(tenantId);
  const projects = useProjects(tenantId);
  const manage = member !== undefined && canManageProjects(member);
  const [dialog, setDialog] = useState<Project | "new">();
  const [cabinetsFor, setCabinetsFor] = useState<Project>();
  const [closing, setClosing] = useState<Project>();
  const [templatesFor, setTemplatesFor] = useState<Project>();
  const [importFor, setImportFor] = useState<Project>();
  const queryClient = useQueryClient();
  const notify = useNotify();

  const setStatus = useMutation({
    mutationFn: async ({
      project,
      close,
    }: {
      readonly project: Project;
      readonly close: boolean;
    }) => {
      const options = {
        params: { path: { id: project.id }, header: tenantHeader(tenantId) },
        body: { version: project.version },
      };
      return unwrap(
        close
          ? await api.POST("/projects/{id}/close", options)
          : await api.POST("/projects/{id}/reopen", options),
      );
    },
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(
        project.status === "closed"
          ? `«${project.name}» abgeschlossen; seine Schaltschränke sind frei`
          : `«${project.name}» wieder eröffnet`,
        "ok",
      );
    },
    onError: (error) => notify(message(error), "bad"),
  });

  return (
    <section className="app-view" aria-labelledby="projects-title">
      <title>Projekte · InfraLink</title>
      <PanelHeader
        title={<span id="projects-title">Projekte</span>}
        actions={
          manage ? (
            <Button icon="plus" variant="primary" onClick={() => setDialog("new")}>
              Projekt
            </Button>
          ) : null
        }
      />
      {projects.isError ? (
        <LoadError error={projects.error} onRetry={() => void projects.refetch()} />
      ) : (projects.data ?? []).length === 0 ? (
        <EmptyState
          title={projects.isPending ? "Wird geladen …" : "Keine Projekte"}
          text={
            projects.isPending
              ? ""
              : manage
                ? "Legen Sie das erste Projekt an."
                : "Sie sind keinem Projekt zugewiesen."
          }
        />
      ) : (
        <TableScroll label="Projekte">
          <table className="il-table app-table app-projects">
            <thead>
              <tr>
                <th scope="col">Projekt</th>
                <th scope="col">Katalogversion</th>
                <th scope="col">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {(projects.data ?? []).map((project) => (
                <tr key={project.id}>
                  <td>
                    <strong>{project.name}</strong>{" "}
                    <Tag>{project.status === "open" ? "aktiv" : "abgeschlossen"}</Tag>
                    <div>
                      {formatDate(project.startDate)} – {formatDate(project.endDate)}
                    </div>
                    <div>
                      {PHASE_LABEL[project.phase]} · {project.cabinetIds.length}{" "}
                      {project.cabinetIds.length === 1 ? "Schaltschrank" : "Schaltschränke"}
                    </div>
                  </td>
                  <td>
                    <CatalogBinding
                      tenantId={tenantId}
                      project={project}
                      editable={manage && project.status === "open"}
                    />
                  </td>
                  <td>
                    <div className="app-actions">
                      <Link
                        to="/m/$tenantId/projekte/$projectId/plaene"
                        params={{ tenantId, projectId: project.id }}
                        className="il-btn il-btn-sm il-btn-ghost"
                        aria-label={`Prinzipschemata von «${project.name}»`}
                      >
                        Prinzipschemata
                      </Link>
                      <Link
                        to="/m/$tenantId/projekte/$projectId/material"
                        params={{ tenantId, projectId: project.id }}
                        className="il-btn il-btn-sm il-btn-ghost"
                        aria-label={`Materialauszug von «${project.name}»`}
                      >
                        Materialauszug
                      </Link>
                      {project.costing ? (
                        <Link
                          to="/m/$tenantId/projekte/$projectId/kalkulation"
                          params={{ tenantId, projectId: project.id }}
                          className="il-btn il-btn-sm il-btn-ghost"
                          aria-label={
                            (project.costing === "offers" ? "Offerten" : "Kalkulation") +
                            " von «" +
                            project.name +
                            "»"
                          }
                        >
                          {project.costing === "offers" ? "Offerten" : "Kalkulation"}
                        </Link>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Projektvorlagen von «${project.name}»`}
                        onClick={() => setTemplatesFor(project)}
                      >
                        Projektvorlagen
                      </Button>
                      {project.status === "open" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`B5-Import in «${project.name}»`}
                          onClick={() => setImportFor(project)}
                        >
                          B5-Import
                        </Button>
                      ) : null}
                      {manage ? (
                        <>
                          <Link
                            to="/m/$tenantId/projekte/$projectId/pilot"
                            params={{ tenantId, projectId: project.id }}
                            className="il-btn il-btn-sm il-btn-ghost"
                            aria-label={"Pilotprotokoll von «" + project.name + "»"}
                          >
                            Pilotprotokoll
                          </Link>
                          <Button size="sm" variant="ghost" onClick={() => setDialog(project)}>
                            Bearbeiten
                          </Button>
                          {project.status === "open" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setCabinetsFor(project)}
                            >
                              Schaltschränke
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={setStatus.isPending}
                            onClick={() =>
                              project.status === "open"
                                ? setClosing(project)
                                : setStatus.mutate({ project, close: false })
                            }
                          >
                            {project.status === "open" ? "Abschliessen" : "Wieder eröffnen"}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {closing === undefined ? null : (
        <Dialog
          open
          title={`«${closing.name}» abschliessen?`}
          onClose={() => setClosing(undefined)}
          footer={
            <>
              <Button onClick={() => setClosing(undefined)}>Abbrechen</Button>
              <Button
                variant="primary"
                disabled={setStatus.isPending}
                onClick={() => {
                  setStatus.mutate({ project: closing, close: true });
                  setClosing(undefined);
                }}
              >
                Abschliessen
              </Button>
            </>
          }
        >
          <p>
            Seine {closing.cabinetIds.length} Schaltschränke werden frei und können einem anderen
            Projekt zugewiesen werden (FA-304). Planer und Unternehmer bearbeiten sie in diesem
            Projekt nicht mehr.
          </p>
        </Dialog>
      )}
      {dialog === undefined ? null : (
        <ProjectDialog
          tenantId={tenantId}
          project={dialog === "new" ? undefined : dialog}
          onClose={() => setDialog(undefined)}
        />
      )}
      {importFor === undefined ? null : (
        <B5ImportDialog
          tenantId={tenantId}
          project={importFor}
          onClose={() => setImportFor(undefined)}
        />
      )}
      {templatesFor === undefined ? null : (
        <ProjectTemplatesDialog
          tenantId={tenantId}
          project={templatesFor}
          onClose={() => setTemplatesFor(undefined)}
        />
      )}
      {cabinetsFor === undefined ? null : (
        <CabinetsDialog
          tenantId={tenantId}
          project={
            (projects.data ?? []).find((entry) => entry.id === cabinetsFor.id) ?? cabinetsFor
          }
          onClose={() => setCabinetsFor(undefined)}
        />
      )}
    </section>
  );
}

type ProjectDialogProps = {
  readonly tenantId: string;
  readonly project: Project | undefined;
  readonly onClose: () => void;
};

function ProjectDialog({ tenantId, project, onClose }: ProjectDialogProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [name, setName] = useState(project?.name ?? "");
  const [phase, setPhase] = useState<ProjectPhase>(project?.phase ?? "phase-3");
  const [startDate, setStartDate] = useState(project?.startDate ?? "");
  const [endDate, setEndDate] = useState(project?.endDate ?? "");
  const [error, setError] = useState<string>();
  const datesInvalid = startDate !== "" && endDate !== "" && endDate < startDate;

  const save = useMutation({
    mutationFn: async () => {
      const header = tenantHeader(tenantId);
      const body = { name: name.trim(), phase, startDate, endDate };
      return project === undefined
        ? unwrap(await api.POST("/projects", { params: { header }, body }))
        : unwrap(
            await api.PATCH("/projects/{id}", {
              params: { path: { id: project.id }, header },
              body: { ...body, version: project.version },
            }),
          );
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`Projekt «${saved.name}» gespeichert`, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!datesInvalid) {
      save.mutate();
    }
  }

  return (
    <Dialog
      open
      title={project === undefined ? "Projekt anlegen" : `Projekt «${project.name}»`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" form="project-form" variant="primary" disabled={save.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      <form id="project-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="Phase"
          value={phase}
          options={[
            { value: "phase-3", label: PHASE_LABEL["phase-3"] },
            { value: "phase-5", label: PHASE_LABEL["phase-5"] },
          ]}
          onChange={(event) => setPhase(event.target.value === "phase-5" ? "phase-5" : "phase-3")}
        />
        <div className="app-form-row">
          <Field
            label="Start"
            type="date"
            required
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
          <Field
            label="Ende"
            type="date"
            required
            min={startDate === "" ? undefined : startDate}
            value={endDate}
            error={datesInvalid ? "Das Ende liegt vor dem Start (FA-301)." : undefined}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </div>
      </form>
    </Dialog>
  );
}

type CabinetsDialogProps = {
  readonly tenantId: string;
  readonly project: Project;
  readonly onClose: () => void;
};

/** Schaltschränke eines Projekts zuweisen und entfernen (FA-302); FA-304 meldet das andere aktive Projekt. */
function CabinetsDialog({ tenantId, project, onClose }: CabinetsDialogProps) {
  const queryClient = useQueryClient();
  const groups = useQuery(buildingGroupsQuery(tenantId));
  const [groupId, setGroupId] = useState("");
  const cabinets = useQuery({ ...cabinetsQuery(tenantId, groupId), enabled: groupId !== "" });
  const [error, setError] = useState<string>();
  const assigned = new Set(project.cabinetIds);

  const toggle = useMutation({
    mutationFn: async ({
      cabinetId,
      add,
    }: {
      readonly cabinetId: string;
      readonly add: boolean;
    }) => {
      const options = {
        params: { path: { id: project.id, cabinetId }, header: tenantHeader(tenantId) },
      };
      const outcome = add
        ? await api.PUT("/projects/{id}/cabinets/{cabinetId}", options)
        : await api.DELETE("/projects/{id}/cabinets/{cabinetId}", options);
      if (!outcome.response.ok) {
        unwrap({ ...outcome, data: undefined });
      }
    },
    onSuccess: async () => {
      setError(undefined);
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
    },
    onError: (failure) => setError(message(failure)),
  });

  return (
    <Dialog
      open
      wide
      title={`Schaltschränke in «${project.name}»`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Fertig</Button>}
    >
      <div className="app-form">
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Gebäudegruppe"
          value={groupId}
          options={[
            { value: "", label: "– wählen –" },
            ...(groups.data ?? []).map((group) => ({
              value: group.id,
              label: `${String(group.number).padStart(3, "0")} ${group.name}`,
            })),
          ]}
          onChange={(event) => setGroupId(event.target.value)}
        />
        {groupId === "" ? null : (cabinets.data ?? []).length === 0 ? (
          <p>{cabinets.isPending ? "Wird geladen …" : "Keine Schaltschränke in dieser Gruppe."}</p>
        ) : (
          <TableScroll label="Schaltschränke der Gruppe">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Schaltschrank</th>
                  <th scope="col">Bezeichnung</th>
                  <th scope="col">
                    <span className="il-visually-hidden">Aktion</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(cabinets.data ?? []).map((cabinet) => {
                  const inProject = assigned.has(cabinet.id);
                  return (
                    <tr key={cabinet.id}>
                      <td className="il-mono">{cabinet.number}</td>
                      <td>{cabinet.name}</td>
                      <td>
                        <Button
                          size="sm"
                          variant={inProject ? "ghost" : "secondary"}
                          disabled={toggle.isPending}
                          aria-label={`${cabinet.number} ${inProject ? "aus dem Projekt entfernen" : "zuweisen"}`}
                          onClick={() => toggle.mutate({ cabinetId: cabinet.id, add: !inProject })}
                        >
                          {inProject ? "Entfernen" : "Zuweisen"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Katalogversion eines Projekts (Issue #48): ohne Bindung gilt die neueste veröffentlichte. Binden darf nur der
 * Bauherr, und nur an veröffentlichte Versionen; der Server prüft beides.
 */
function CatalogBinding({
  tenantId,
  project,
  editable,
}: {
  readonly tenantId: string;
  readonly project: Project;
  readonly editable: boolean;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const versions = useQuery(catalogVersionsQuery(tenantId));
  const published = (versions.data ?? []).filter((entry) => entry.status === "published");
  const bound = published.find((entry) => entry.id === project.catalogVersionId);
  const bind = useMutation({
    mutationFn: async (catalogVersionId: string) => {
      const outcome = await api.PUT("/projects/{id}/catalog-version", {
        params: { path: { id: project.id }, header: tenantHeader(tenantId) },
        body: { catalogVersionId, version: project.version },
      });
      if (!outcome.response.ok) {
        unwrap({ ...outcome, data: undefined });
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`«${project.name}» an die Katalogversion gebunden`, "ok");
    },
    onError: (failure) => notify(message(failure), "bad"),
  });
  if (!editable || published.length === 0) {
    return <>{bound?.label ?? published[0]?.label ?? "Neueste veröffentlichte Version"}</>;
  }
  return (
    <>
      <span className="il-field-hint">
        {bound?.label ?? published[0]?.label ?? "Neueste veröffentlichte Version"}
      </span>
      <select
        className="il-select"
        aria-label={`Katalogversion für «${project.name}»`}
        value={project.catalogVersionId ?? ""}
        disabled={bind.isPending}
        onChange={(event) => {
          if (event.target.value !== "") {
            bind.mutate(event.target.value);
          }
        }}
      >
        {project.catalogVersionId === null ? (
          <option value="">neueste veröffentlichte</option>
        ) : null}
        {published.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
    </>
  );
}
