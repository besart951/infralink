import { useState } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PilotAction, PilotTarget } from "@infralink/domain";
import { canManageProjects, samePilotTarget } from "@infralink/domain";
import { useMember } from "../../api/use-member.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { pilotsQuery, savePilot } from "../../api/pilot-queries.ts";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Dialog, Field, PanelHeader, EmptyState } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { PilotEditor } from "./PilotEditor.tsx";
import { PilotJournal } from "./PilotJournal.tsx";
import { modes } from "./pilot-labels.ts";
import type { PilotEdit } from "./pilot-labels.ts";
import "../engineering/engineering.css";
import "./pilot.css";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/pilot");
type Draft = {
  readonly edit: PilotEdit;
  readonly code: string;
  readonly version: number;
  readonly targets: ReadonlyArray<PilotTarget>;
};
export function PilotPage() {
  const scope = route.useParams();
  const member = useMember(scope.tenantId);
  return (
    <div className="app-view app-engineering">
      <title>Pilotprotokoll · InfraLink</title>
      <PanelHeader
        title="Pilotprotokoll"
        actions={
          <Link className="il-btn" to="/m/$tenantId/projekte" params={{ tenantId: scope.tenantId }}>
            Projekte
          </Link>
        }
      />
      <div className="app-eng-work app-pilot">
        {!member ? (
          <progress aria-label="Projektzugriff wird geprüft" />
        ) : canManageProjects(member) ? (
          <PilotWork
            key={scope.tenantId + scope.projectId + member.userId}
            scope={scope}
            userId={member.userId}
          />
        ) : (
          <EmptyState
            title="Zugriff eingeschränkt"
            text="Nur die Bauherrschaft darf das Pilotprotokoll führen."
          />
        )}
      </div>
    </div>
  );
}

function PilotWork({ scope, userId }: { readonly scope: ProjectScope; readonly userId: string }) {
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const query = pilotsQuery(scope, userId);
  const view = useQuery(query);
  const [pick, select] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [notice, setNotice] = useState("");
  function reset() {
    setDraft(undefined);
    setDirty(false);
    setDiscard(false);
  }
  const save = useMutation({
    mutationFn: async ({
      code,
      version,
      action,
    }: {
      code: string;
      version: number;
      action: PilotAction;
    }) => {
      await verifyDraftSession(client, session.data);
      return savePilot(scope, code, version, action);
    },
    onSuccess: (item) => {
      client.setQueryData(query.queryKey, (prior) =>
        prior
          ? {
              ...prior,
              entries: [
                ...prior.entries.filter((e) => e.code !== item.code || e.version !== item.version),
                item,
              ],
            }
          : prior,
      );
      select(item.code);
      reset();
      setNotice("Eintrag " + item.version + " in " + item.code + " gespeichert.");
    },
    onSettled: () => client.invalidateQueries({ queryKey: query.queryKey }),
  });
  const data = view.data;
  if (!data || (view.isError && [401, 403, 404].includes(problemOf(view.error)?.status ?? 0))) {
    return view.isError ? (
      <LoadError error={view.error} onRetry={() => void view.refetch()} />
    ) : (
      <progress aria-label="Pilotprotokoll wird geladen" />
    );
  }
  const options = data.entries.flatMap(({ version, action, code }) =>
    version === 1 && action.kind === "start"
      ? [
          {
            value: code,
            label: code + " · " + modes[action.mode] + " · " + action.target.cabinetNumber,
          },
        ]
      : [],
  );
  const code = draft?.code ?? pick ?? options[0]?.value ?? "";
  const entries = data.entries
    .filter((entry) => entry.code === code)
    .sort((a, b) => a.version - b.version);
  const version = entries.at(-1)?.version ?? 0;
  const stale = Boolean(
    draft &&
    (draft.version !== version ||
      ((draft.edit.kind === "start" || draft.edit.kind === "resume") &&
        (draft.targets.length !== data.targets.length ||
          draft.targets.some((target, i) => {
            const next = data.targets[i];
            return !next || !samePilotTarget(target, next);
          })))),
  );
  const editable = data.editable && !view.isError;
  function begin(edit: PilotEdit) {
    setNotice("");
    save.reset();
    setDraft({
      edit,
      code: edit.kind === "start" ? "" : code,
      targets: view.data?.targets ?? [],
      version: edit.kind === "start" ? 0 : version,
    });
  }
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-stack">
          <strong>{data.project}</strong>
          <p>Stammdaten aus der Anlagedatenbank · B5 als Kontrolle · Keine Produktivumstellung</p>
        </div>
        {editable && !draft && data.targets.length > 0 ? (
          <Button
            variant={options.length === 0 ? "primary" : "secondary"}
            icon="plus"
            onClick={() => begin({ kind: "start" })}
          >
            Neuer Pilotauftrag
          </Button>
        ) : null}
      </div>
      {view.isError ? <LoadError error={view.error} onRetry={() => void view.refetch()} /> : null}
      {!data.editable ? <p>Projekt abgeschlossen. Die Protokolle bleiben lesbar.</p> : null}
      {editable && !data.targets.length ? (
        <p>Für einen neuen Auftrag zuerst einen Schaltschrank mit SPS zuordnen.</p>
      ) : null}
      <div role="status" className="app-pilot-notice">
        {notice}
      </div>
      {draft ? (
        <div className="app-eng-stack">
          {draft.code ? (
            <p>
              <strong>{draft.code}</strong> · Stand {draft.version}
            </p>
          ) : null}
          {stale ? (
            <div role="alert" className="app-form-alert">
              Der Stand hat sich geändert. Ihre Eingaben bleiben in diesem Tab. Bitte den aktuellen
              Verlauf prüfen und den Entwurf neu beginnen.
            </div>
          ) : null}
          <PilotEditor
            edit={draft.edit}
            targets={draft.targets}
            entries={entries}
            disabled={stale || !editable}
            saving={save.isPending}
            serverError={
              save.error
                ? (problemOf(save.error)?.message ??
                  "Der Eintrag konnte nicht gespeichert werden. Bitte erneut versuchen.")
                : ""
            }
            save={(newCode, action) =>
              save.mutate({ code: draft.code || newCode, version: draft.version, action })
            }
            cancel={() => (dirty ? setDiscard(true) : reset())}
            change={() => {
              setDirty(true);
              if (save.isError) {
                save.reset();
              }
            }}
          />
          {entries.length ? (
            <details open={stale}>
              <summary>Aktueller Verlauf</summary>
              <PilotJournal
                targets={data.targets}
                entries={entries}
                editable={false}
                onEdit={begin}
              />
            </details>
          ) : null}
        </div>
      ) : options.length ? (
        <>
          <Field
            label="Pilotauftrag"
            value={code}
            options={options}
            onChange={(event) => {
              setNotice("");
              select(event.currentTarget.value);
            }}
          />
          <PilotJournal
            targets={data.targets}
            entries={entries}
            editable={editable}
            onEdit={begin}
          />
        </>
      ) : (
        <EmptyState
          title="Noch kein Auftrag erfasst"
          text="Für einen Testlauf den Kontrollstand, die beiden Quellstände und einen geprüften Wiederherstellungspunkt bereithalten."
        />
      )}
      <Dialog
        open={discard}
        title="Eingaben verwerfen?"
        onRequestClose={() => setDiscard(false)}
        footer={
          <>
            <Button onClick={() => setDiscard(false)}>Weiter bearbeiten</Button>
            <Button variant="danger" onClick={reset}>
              Verwerfen
            </Button>
          </>
        }
      >
        Der ungespeicherte Eintrag geht verloren.
      </Dialog>
      <UnsavedChangesGuard dirty={dirty} formSaving={save.isPending} onDiscard={reset} />
    </>
  );
}
