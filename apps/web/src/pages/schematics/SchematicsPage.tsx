import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { listQuery, planKey, uploadPlan } from "../../api/plan-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { projectsQuery } from "../../api/structure-queries.ts";
import { Button, Dialog, EmptyState, Field, PanelHeader, Tag } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import "./plans.css";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/plaene");

export function SchematicsPage() {
  const scope = route.useParams();
  const { tenantId, projectId } = scope;
  const list = useQuery(listQuery(scope));
  const project = useQuery(projectsQuery(tenantId)).data?.find((p) => p.id === projectId);
  const [adding, setAdding] = useState(false);
  const data = list.data;
  return (
    <section className="app-view" aria-labelledby="schematics-title">
      <title>Prinzipschemata · InfraLink</title>
      <PanelHeader
        title={<span id="schematics-title">Prinzipschemata</span>}
        actions={
          data?.canEdit ? (
            <Button icon="plus" variant="primary" onClick={() => setAdding(true)}>
              PDF laden
            </Button>
          ) : null
        }
      />
      <div className="plans-crumb">
        <Link to="/m/$tenantId/projekte" params={{ tenantId }}>
          Projekte
        </Link>{" "}
        / {project?.name} {data && !data.canEdit ? <Tag>Nur lesen</Tag> : null}
      </div>
      {list.isError ? (
        <LoadError error={list.error} onRetry={() => void list.refetch()} />
      ) : !data ? (
        <p role="status">Pläne werden geladen …</p>
      ) : data.plans.length === 0 ? (
        <EmptyState
          title="Noch keine Pläne"
          text={
            data.canEdit
              ? "Laden Sie ein Lüftungsschema als PDF. Geräte und Regelzonen können Sie vor der Vergabe prüfen und ergänzen."
              : "Dieses Projekt enthält noch kein Prinzipschema."
          }
        />
      ) : (
        <ul className="plans-list">
          {data.plans.map((p) => (
            <li key={p.id}>
              <Link
                to="/m/$tenantId/projekte/$projectId/plaene/$planId"
                params={{ ...scope, planId: p.id }}
              >
                <strong>{p.fileName}</strong>
                <Tag>Stand {p.version}</Tag>
                <span>Plan öffnen</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && data?.canEdit ? <NewPlan scope={scope} close={() => setAdding(false)} /> : null}
    </section>
  );
}

function NewPlan({ scope, close }: { readonly scope: ProjectScope; readonly close: () => void }) {
  const session = useQuery(sessionQuery);
  const client = useQueryClient();
  const navigate = useNavigate();
  const inspect = useMutation({
    mutationFn: async (file: File) => (await import("./pdf-loader.ts")).inspectPdf(file),
  });
  const draft = inspect.data?.ok ? inspect.data.value : undefined;
  const upload = useMutation({
    mutationFn: async (input: NonNullable<typeof draft>) => {
      await verifyDraftSession(client, session.data);
      return uploadPlan(scope, input.file, input.drawing);
    },
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: planKey(scope) });
      await navigate({
        to: "/m/$tenantId/projekte/$projectId/plaene/$planId",
        params: { ...scope, planId: saved.id },
      });
    },
  });
  const plan = draft?.drawing;
  return (
    <Dialog
      open
      title="Prinzipschema laden"
      onClose={() => {
        if (!upload.isPending) {
          close();
        }
      }}
      footer={
        <>
          <Button disabled={upload.isPending} onClick={close}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            disabled={!draft || upload.isPending}
            onClick={() => {
              if (draft) {
                upload.mutate(draft);
              }
            }}
          >
            {upload.isPending ? "Speichert …" : "Speichern und öffnen"}
          </Button>
        </>
      }
    >
      <div className="app-form" inert={upload.isPending}>
        <Field
          type="file"
          label="PDF auswählen"
          accept=".pdf,application/pdf"
          hint="Bis 20 MB und 50 Seiten. Die Auswertung läuft lokal im Browser."
          onChange={(event) => {
            if ("files" in event.target) {
              const file = event.target.files?.[0];
              upload.reset();
              if (file) {
                inspect.mutate(file);
              } else {
                inspect.reset();
              }
            }
          }}
        />
        <div role="status">
          {inspect.isPending ? "Text und Zeichnung werden geprüft …" : null}
          {draft && plan ? (
            <>
              <strong>
                {plan.pages.length} {plan.pages.length === 1 ? "Seite" : "Seiten"} ·{" "}
                {plan.positions.length} Positionen
              </strong>
              <p>
                {plan.rooms.length} Planräume · {plan.zones.length} vorgeschlagene Regelzonen
              </p>
              {draft.manual.length ? (
                <p>
                  Keine eindeutigen Symbole auf Seite {draft.manual.join(", ")}. Sie können
                  Positionen dort von Hand markieren.
                </p>
              ) : null}
              <p>
                Das Original und die Vorschläge werden im Projekt gespeichert. Es entstehen noch
                keine Feldgeräte.
              </p>
            </>
          ) : null}
        </div>
        {inspect.isError || inspect.data?.ok === false ? (
          <p className="il-field-error" role="alert">
            {inspect.data?.ok === false
              ? inspect.data.error
              : "Die lokale Datei konnte nicht gelesen werden. Bitte erneut wählen."}
          </p>
        ) : null}
        {upload.isError ? (
          <p className="il-field-error" role="alert">
            {problemOf(upload.error)?.message ??
              "Plan konnte nicht gespeichert werden. Bitte erneut versuchen."}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
