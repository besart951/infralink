import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  hasNewerBlock,
  applyFunctionBlock,
  functionSections,
  validateFunction,
} from "@infralink/domain";
import type { FunctionBlock, FunctionItem } from "@infralink/domain";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import {
  functionsKey,
  functionsQuery,
  reportQuery,
  saveReport,
} from "../../api/function-queries.ts";
import type { Functions } from "../../api/function-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Chip, Dialog, DraftStatus, Field, Tag } from "../../design-system/index.ts";
import { ConflictChoices } from "../../drafts/ConflictChoices.tsx";
import type { Decisions } from "../../drafts/merge-fields.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { functionCounts, mergeFunctions } from "./function-edit.ts";
import { FunctionEditor } from "./FunctionEditor.tsx";
import type { FunctionPick } from "./FunctionEditor.tsx";
import { FunctionLibrary } from "./FunctionLibrary.tsx";
import { FunctionOutput, FunctionComparison } from "./FunctionOutput.tsx";

type Draft = {
  version: number;
  projectId: string;
  base: Array<FunctionItem>;
  items: Array<FunctionItem>;
  fields: number;
};
function Reconcile({
  data,
  draft,
  apply,
}: {
  data: Functions;
  draft: Draft;
  apply: (next: Array<FunctionItem>) => void;
}) {
  const [decisions, choose] = useState<Decisions>({});
  const merged = mergeFunctions(
    draft.base,
    draft.items,
    data.report?.items ?? [],
    data.blocks,
    decisions,
  );
  return (
    <div className="app-eng-stack app-eng-empty">
      <strong role="alert">
        Der Funktionsbeschrieb hat sich geändert. {merged.pending} Entscheidungen offen.
      </strong>
      <ConflictChoices items={merged.conflicts} decisions={decisions} choose={choose} />
      <div>
        <Button variant="primary" disabled={merged.pending > 0} onClick={() => apply(merged.items)}>
          Abgleich in Entwurf übernehmen
        </Button>
      </div>
    </div>
  );
}
export function FunctionPanel({ scope }: { scope: ControllerScope }) {
  const client = useQueryClient(),
    session = useQuery(sessionQuery);
  const view = useQuery(functionsQuery(scope));
  const [request, show] = useState<{ projectId: string; version: number }>();
  const revision =
    request &&
    view.data?.project?.id === request.projectId &&
    view.data.history.some((h) => h.version === request.version)
      ? request.version
      : undefined;
  const archive = useQuery(reportQuery(scope, view.data?.project?.id, revision));
  const [library, publish] = useState<FunctionBlock | null>();
  const [draft, edit] = useState<Draft>();
  const [choice, choose] = useState("");
  const [selection, setPick] = useState<{
    source?: string;
    projectId: string;
    itemId: string;
    choice: FunctionPick;
  }>();
  const [selected, select] = useState("");
  const [discard, ask] = useState(false);
  const [notice, tell] = useState("");
  const save = useMutation({
    mutationFn: async (d: Draft) => {
      await verifyDraftSession(client, session.data);
      return saveReport(scope, { projectId: d.projectId, version: d.version, items: d.items });
    },
    onSuccess: (report) => {
      client.setQueryData(functionsQuery(scope).queryKey, (prev) =>
        prev?.project?.id === report.projectId ? { ...prev, report } : prev,
      );
      edit(undefined);
      tell("Funktionsbeschrieb v" + report.version + " gespeichert.");
    },
    onSettled: () => client.invalidateQueries({ queryKey: functionsKey(scope) }),
  });
  function reset() {
    edit(undefined);
    ask(false);
    setPick(undefined);
    save.reset();
    tell("");
  }
  const data = view.data;
  const blocked = view.isError && [401, 403, 404].includes(problemOf(view.error)?.status ?? 0);
  if (blocked || (!data && view.isError)) {
    return <LoadError error={view.error} onRetry={() => void view.refetch()} />;
  }
  if (!data) {
    return <p role="status">Funktionsbibliothek wird geladen …</p>;
  }
  const { project, blocks, report, canEdit } = data;
  const saved = revision
    ? archive.isError || view.isError
      ? null
      : (archive.data ?? null)
    : report;
  const items = draft?.items ?? saved?.items ?? [];
  const sections = functionSections(items, blocks);
  const open = sections.reduce((n, s) => n + s.open.length, 0);
  const active = items.find((item) => item.id === selected) ?? items[0];
  const pick =
    selection &&
    selection.source === report?.id &&
    selection.itemId === active?.id &&
    selection.projectId === project?.id &&
    canEdit
      ? selection.choice
      : undefined;
  const block = blocks.find((b) => b.id === active?.blockId);
  const option = blocks.find((b) => b.id === choice);
  const newer = option && hasNewerBlock(blocks, option);
  const conflict = draft && draft.version !== (report?.version ?? 0);
  const locked = draft && (!canEdit || project?.id !== draft.projectId);
  const editable = canEdit && !revision && !conflict && !locked && !save.isPending;
  const dirty = Boolean(draft || pick);
  const stale = !revision && validateFunction(items, blocks, data.devices).length > 0;
  function apply(next: Array<FunctionItem>) {
    if (!project) {
      return;
    }
    const base = report?.items ?? [];
    const fields = mergeFunctions(base, next, base, blocks).fields;
    setPick(undefined);
    save.reset();
    tell("");
    edit(
      fields
        ? { projectId: project.id, version: report?.version ?? 0, items: next, base, fields }
        : undefined,
    );
  }
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>{project?.name ?? "Kein offenes Projekt"}</strong>
          <Tag>
            {revision
              ? "Archiv · v" + revision
              : report
                ? "Arbeitsstand v" + report.version
                : "Noch kein Beschrieb"}
          </Tag>
          {!canEdit || revision ? <Tag>Nur lesen</Tag> : null}
          <span>{functionCounts(items.length, open)}</span>
        </div>
        <div className="app-eng-actions">
          {dirty ? (
            <Button disabled={save.isPending} onClick={() => ask(true)}>
              Verwerfen
            </Button>
          ) : null}
          <FunctionOutput
            scope={scope}
            selected={saved}
            disabled={dirty || view.isError || archive.isError}
          />
          {canEdit && !revision && !conflict ? (
            <Button
              variant="primary"
              disabled={!draft || !editable || Boolean(pick) || stale || view.isError}
              onClick={() => {
                if (draft) {
                  save.mutate(draft);
                }
              }}
            >
              Alle speichern
            </Button>
          ) : null}
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {canEdit && !revision ? (
        <DraftStatus
          fields={(draft?.fields ?? 0) + Number(Boolean(pick))}
          saving={save.isPending}
        />
      ) : null}
      {view.isError ? <LoadError error={view.error} onRetry={() => void view.refetch()} /> : null}
      {save.isError ? (
        <p role="alert" className="il-field-error">
          {problemOf(save.error)?.message ?? "Speichern fehlgeschlagen. Bitte erneut versuchen."}
        </p>
      ) : null}
      {locked ? (
        <p role="alert">
          Projekt oder Rechte geändert. Der Entwurf bleibt im Tab, Speichern ist gesperrt.
        </p>
      ) : conflict && draft ? (
        <Reconcile key={report?.id} draft={draft} data={data} apply={apply} />
      ) : null}
      {stale ? (
        <p role="alert" className="il-field-error">
          Gerätebezüge prüfen. Vor dem Speichern geänderte Bezüge erneut bestätigen oder lösen.
        </p>
      ) : null}
      {selection && !pick ? (
        <p role="alert">
          Die Zuordnung wurde während der Auswahl geändert. Bitte Bezug erneut auswählen.
        </p>
      ) : null}
      {pick ? (
        <p role="status">Auswahl bestätigen oder abbrechen, bevor Sie die Funktion wechseln.</p>
      ) : null}
      {!dirty && data.history.length ? (
        <Field
          label="Beschrieb öffnen"
          value={String(revision ?? "")}
          options={[
            { value: "", label: "Aktueller Stand" },
            ...data.history.map((h) => ({
              value: String(h.version),
              label:
                "v" + h.version + " · " + new Date(h.at).toLocaleString("de-CH") + " · " + h.by,
            })),
          ]}
          onChange={(e) => {
            show(
              e.target.value && project
                ? { version: Number(e.target.value), projectId: project.id }
                : undefined,
            );
            setPick(undefined);
            select("");
            tell("");
            save.reset();
          }}
        />
      ) : null}
      {revision && archive.isError ? (
        <LoadError error={archive.error} onRetry={() => void archive.refetch()} />
      ) : null}
      {revision && archive.isPending ? <p role="status">Archiv wird geladen …</p> : null}
      {!revision ? (
        <div className="app-eng-stack app-eng-empty">
          <div className="app-eng-heading">
            <strong>Funktionsbibliothek</strong>
            {data.canPublish ? (
              <div className="app-eng-actions">
                {option && !newer ? (
                  <Button
                    size="sm"
                    disabled={dirty || view.isError}
                    onClick={() => publish(option)}
                  >
                    Neue Fassung
                  </Button>
                ) : null}
                <Button size="sm" disabled={dirty || view.isError} onClick={() => publish(null)}>
                  Neuer Baustein
                </Button>
              </div>
            ) : null}
          </div>
          {blocks.length ? (
            <div className="app-eng-actions app-eng-library">
              <Field
                label="Freigegebener Baustein"
                value={choice}
                options={[
                  { label: "Fassung wählen", value: "" },
                  ...blocks.map((b) => ({
                    value: b.id,
                    label: b.definition.name + " · v" + b.version,
                  })),
                ]}
                onChange={(e) => choose(e.target.value)}
              />
              {editable ? (
                <Button
                  disabled={!option || Boolean(pick) || items.length >= 1000}
                  onClick={() => {
                    if (option) {
                      const item = applyFunctionBlock(option, crypto.randomUUID());
                      apply([...items, item]);
                      select(item.id);
                    }
                  }}
                >
                  Zum Beschrieb hinzufügen
                </Button>
              ) : null}
            </div>
          ) : (
            <p>Es liegt noch keine fachlich geprüfte Fassung vor.</p>
          )}
          {option ? (
            <details>
              <summary>
                Fachquelle und Inhalt · {option.definition.name} v{option.version}
              </summary>
              <p className="app-eng-prose">{option.definition.source}</p>
              <p>
                Freigegeben am {new Date(option.approvedAt).toLocaleString("de-CH")}
                {option.approvedBy ? " von " + option.approvedBy : ""}
              </p>
              <p className="app-eng-prose">{option.definition.text}</p>
              <p>
                {option.definition.parameters
                  .map((p) => p.label)
                  .concat(option.definition.references.map((r) => r.label))
                  .join(" · ")}
              </p>
              {option.definition.checks.map((c) => (
                <p key={c.id}>
                  {c.action} · {c.expected}
                </p>
              ))}
            </details>
          ) : null}
          {newer ? <p>Eine neuere Fassung ist verfügbar. Die Auswahl bleibt unverändert.</p> : null}
        </div>
      ) : null}
      {sections.length ? (
        <div className="app-eng-modules" role="group" aria-label="Funktionen">
          {sections.map((s, i) => (
            <Chip
              key={s.id}
              disabled={Boolean(pick)}
              active={s.id === active?.id}
              onClick={() => select(s.id)}
            >
              {i + 1} · {s.name}
              {s.open.length ? " · " + s.open.length + " offen" : ""}
            </Chip>
          ))}
        </div>
      ) : null}
      {active && block ? (
        <FunctionEditor
          key={active.id}
          block={block}
          original={saved?.items.find((i) => i.id === active.id)}
          item={active}
          devices={data.devices}
          editable={Boolean(editable)}
          pick={pick}
          setPick={(next) =>
            setPick(
              next && project
                ? { source: report?.id, projectId: project.id, itemId: active.id, choice: next }
                : undefined,
            )
          }
          change={(value) => apply(items.map((i) => (i.id === active.id ? value : i)))}
          remove={() => {
            apply(items.filter((i) => i.id !== active.id));
            select("");
          }}
        />
      ) : !revision ? (
        <p>
          {project
            ? "Der Beschrieb ist leer. Eine freigegebene Fassung bildet die Grundlage."
            : "Für einen Beschrieb die SPS einem offenen Projekt zuordnen."}
        </p>
      ) : null}
      {saved || draft ? (
        <FunctionComparison
          key={project?.id}
          view={data}
          scope={scope}
          items={items}
          blocks={blocks}
          version={dirty ? 0 : (saved?.version ?? 0)}
        />
      ) : null}
      {library !== undefined ? (
        <FunctionLibrary
          scope={scope}
          previous={library}
          blocks={blocks}
          disabled={view.isError || !data.canPublish}
          close={(b) => {
            publish(undefined);
            if (b) {
              choose(b.id);
              tell(b.definition.name + " v" + b.version + " freigegeben.");
            }
          }}
        />
      ) : null}
      <UnsavedChangesGuard dirty={dirty} formSaving={save.isPending} onDiscard={reset} />
      {discard ? (
        <Dialog
          open
          title="Entwurf verwerfen?"
          onRequestClose={() => ask(false)}
          footer={
            <>
              <Button variant="danger" onClick={reset}>
                Entwurf verwerfen
              </Button>
              <Button variant="primary" onClick={() => ask(false)}>
                Weiter bearbeiten
              </Button>
            </>
          }
        >
          <p>Ungespeicherte Projekttexte, Parameter und Gerätebezüge gehen verloren.</p>
        </Dialog>
      ) : null}
    </>
  );
}
