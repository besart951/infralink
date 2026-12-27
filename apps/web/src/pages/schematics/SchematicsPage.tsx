import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { itemCount } from "./plan-edit.ts";
import { PlanPortfolio } from "./PlanPortfolio.tsx";
import { PlanSeries, seriesName } from "./PlanSeries.tsx";
import type { PlanList, SeriesInput, ProjectScope } from "../../api/plan-queries.ts";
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
  const [adding, setAdding] = useState<string>();
  const data = list.data;
  return (
    <section className="app-view" aria-labelledby="schematics-title">
      <title>Prinzipschemata · InfraLink</title>
      <PanelHeader
        title={<span id="schematics-title">Prinzipschemata</span>}
        actions={
          data?.canEdit ? (
            <Button icon="plus" variant="primary" onClick={() => setAdding("")}>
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
        <>
          <PlanPortfolio scope={scope} />
          <PlanSeries data={data} scope={scope} add={setAdding} />
        </>
      )}
      {adding !== undefined && data?.canEdit ? (
        <NewPlan scope={scope} data={data} parentId={adding} close={() => setAdding(undefined)} />
      ) : null}
    </section>
  );
}

function NewPlan({
  scope,
  close,
  data,
  parentId,
}: {
  scope: ProjectScope;
  close: () => void;
  data: PlanList;
  parentId: string;
}) {
  const active = data.revisions.filter((r) => r.status === "active");
  const [parent, setParent] = useState(parentId);
  const [heading, setHeading] = useState<SeriesInput>();
  const session = useQuery(sessionQuery);
  const client = useQueryClient();
  const navigate = useNavigate();
  const inspect = useMutation({
    mutationFn: async (file: File) => (await import("./pdf-loader.ts")).inspectPdf(file),
  });
  const draft = inspect.data?.ok ? inspect.data.value : undefined;
  const fields = heading ?? draft?.header;
  const selected = active.find((r) => r.id === parent);
  const base = data.plans.find((p) => p.id === selected?.id);
  const duplicate =
    !!selected &&
    data.revisions.some(
      (r) =>
        r.seriesId === selected.seriesId &&
        r.index.toLowerCase() === fields?.index?.trim().toLowerCase(),
    );
  const suggested = active.filter((r) => r.number && r.number === draft?.header.number);
  const upload = useMutation({
    mutationFn: async (input: NonNullable<typeof draft>) => {
      await verifyDraftSession(client, session.data);
      if (!fields) {
        throw new Error("Revisionsangaben fehlen.");
      }
      const revision: SeriesInput = { ...fields };
      if (base) {
        revision.parent = { id: base.id, version: base.version };
      }
      return uploadPlan(scope, input.file, input.drawing, revision);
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
            disabled={
              !draft ||
              upload.isPending ||
              !fields?.title.trim() ||
              !fields.index.trim() ||
              duplicate ||
              (!!parent && !base)
            }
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
              setHeading(undefined);
              setParent(parentId);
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
                {itemCount(plan.pages.length, "Seite", "Seiten")} ·{" "}
                {itemCount(plan.positions.length, "Position", "Positionen")}
              </strong>
              <p>
                {itemCount(plan.rooms.length, "Planraum", "Planräume")} ·{" "}
                {itemCount(
                  plan.zones.length,
                  "vorgeschlagene Regelzone",
                  "vorgeschlagene Regelzonen",
                )}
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
        {draft && fields ? (
          <div className="plan-form">
            <Field
              label="Planreihe"
              options={[
                { value: "", label: "Neue Planreihe" },
                ...active.map((r) => ({
                  label: seriesName(r) + " · Rev. " + r.index,
                  value: r.id,
                })),
              ]}
              value={parent}
              onChange={(e) => setParent(e.target.value)}
            />
            {suggested.length === 1 && !parent && suggested[0] ? (
              <Button onClick={() => setParent(suggested[0]?.id ?? "")}>
                Vorschlag verwenden · {seriesName(suggested[0])}
              </Button>
            ) : null}
            {selected ? (
              <p>Rev. {selected.index} bleibt bis zur bestätigten Übernahme aktuell.</p>
            ) : null}
            <div className="rev-pair">
              <Field
                label="Plannummer"
                value={fields.number}
                maxLength={80}
                onChange={(e) => setHeading({ ...fields, number: e.target.value })}
              />
              <Field
                label="Revisionsindex"
                required
                value={fields.index}
                maxLength={40}
                onChange={(e) => setHeading({ ...fields, index: e.target.value })}
                placeholder="z. B. A"
                error={duplicate ? "In dieser Reihe bereits vergeben." : undefined}
              />
            </div>
            <Field
              label="Plantitel"
              value={fields.title}
              required
              maxLength={200}
              onChange={(e) => setHeading({ ...fields, title: e.target.value })}
            />
            <Field
              label="Gewerk"
              value={fields.trade}
              maxLength={80}
              onChange={(e) => setHeading({ ...fields, trade: e.target.value })}
            />
          </div>
        ) : null}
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
