import { useState } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { articleName, materialTakeoff, materialStageLabels as stages } from "@infralink/domain";
import type { Article } from "@infralink/domain";
import { materialKey, materialsQuery, saveMaterials } from "../../api/material-queries.ts";
import type { Materials } from "../../api/material-queries.ts";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import {
  Button,
  Chip,
  Dialog,
  DraftStatus,
  EmptyState,
  Field,
  PanelHeader,
  Tag,
} from "../../design-system/index.ts";
import { ConflictChoices } from "../../drafts/ConflictChoices.tsx";
import type { Decisions } from "../../drafts/merge-fields.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { materialDraftSheet } from "./material-sheets.ts";
import { LocalSheets } from "../engineering/LocalSheets.tsx";
import { MaterialPicker } from "./MaterialPicker.tsx";
import { MaterialEditor } from "./MaterialEditor.tsx";
import { ArticlePanel } from "./ArticlePanel.tsx";
import { MaterialOutput, versionOptions } from "./MaterialOutput.tsx";
import { mergeMaterials, toForm, toLines } from "./material-edit.ts";
import type { MaterialForm } from "./material-edit.ts";
import "../engineering/engineering.css";
import "./materials.css";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/material");
type Draft = { version: number; base: MaterialForm; value: MaterialForm; fields: number };
function Reconcile({
  draft,
  data,
  apply,
}: {
  draft: Draft;
  data: Materials;
  apply: (value: MaterialForm) => void;
}) {
  const [decisions, choose] = useState<Decisions>({});
  const next = mergeMaterials(
    draft.base,
    draft.value,
    toForm(data.report),
    data.articles,
    decisions,
  );
  return (
    <div className="app-eng-stack app-eng-empty">
      <strong role="alert">
        Der Materialstand hat sich geändert. {next.pending}{" "}
        {next.pending === 1 ? "Entscheidung" : "Entscheidungen"} offen.
      </strong>
      <ConflictChoices decisions={decisions} items={next.conflicts} choose={choose} />
      <div>
        <Button variant="primary" disabled={next.pending > 0} onClick={() => apply(next.value)}>
          Abgleich in Entwurf übernehmen
        </Button>
      </div>
    </div>
  );
}

export function MaterialPage() {
  const scope = route.useParams();
  return (
    <div className="app-view app-engineering">
      <title>Materialauszug · InfraLink</title>
      <PanelHeader
        title="Materialauszug"
        actions={
          <Link className="il-btn" to="/m/$tenantId/projekte" params={{ tenantId: scope.tenantId }}>
            Projekte
          </Link>
        }
      />
      <div className="app-eng-work">
        <MaterialWork scope={scope} key={scope.tenantId + scope.projectId} />
      </div>
    </div>
  );
}
const tabs = [
  ["report", "Materialliste"],
  ["edit", "Zuordnungen"],
  ["catalog", "Artikelkatalog"],
] as const;
type Tab = (typeof tabs)[number][0];

function MaterialWork({ scope }: { scope: ProjectScope }) {
  const client = useQueryClient(),
    session = useQuery(sessionQuery);
  const [draft, edit] = useState<Draft>(),
    [tab, show] = useState<Tab>("report"),
    [choice, pick] = useState("");
  const query = materialsQuery(scope, !draft && tab === "report"),
    view = useQuery(query);
  const [archive, choose] = useState("");
  const [discard, ask] = useState(false),
    [notice, tell] = useState("");
  const revision = view.data?.history.find((h) => String(h.version) === archive)?.version;

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      await verifyDraftSession(client, session.data);
      return saveMaterials(scope, {
        name: d.value.name,
        lines: toLines(d.value),
        version: d.version,
      });
    },
    onSuccess: (report) => {
      client.setQueryData(query.queryKey, (prev) =>
        prev && (prev.report?.version ?? 0) < report.version ? { ...prev, report } : prev,
      );
      edit(undefined);
      show("report");
      choose("");
      tell("Materialauszug v" + report.version + " gespeichert.");
    },
    onSettled: () => client.invalidateQueries({ queryKey: materialKey(scope.tenantId) }),
  });
  const data = view.data;
  if (view.isError && (!data || [401, 403, 404].includes(problemOf(view.error)?.status ?? 0))) {
    return <LoadError error={view.error} onRetry={() => void view.refetch()} />;
  }
  if (!data) {
    return <p role="status">Material wird geladen …</p>;
  }
  const { canEdit, report, articles, sources, history } = data;
  const conflict = draft && draft.version !== (report?.version ?? 0);
  const blocked = Boolean(view.isError || save.isPending || conflict);
  const locked = Boolean(!canEdit || blocked || revision);
  const selected = revision ? history.find((h) => h.version === revision) : report;
  const base = toForm(report),
    form = draft?.value ?? base;
  const active = form.lines.find((l) => l.id === choice) ?? form.lines[0];
  const lineNo = active ? form.lines.indexOf(active) + 1 : 0;
  const { issues, totals } = materialTakeoff(toLines(form), articles, sources);
  const failed = new Map(issues.map((i) => [i.lineId, i]));
  const names = new Map(articles.map((a) => [a.id, articleName(a)]));
  const allowed = tabs.filter(([key]) => key !== "edit" || (canEdit && !revision));
  const visible = allowed.find(([key]) => key === tab)?.[0] ?? "report";
  function apply(value: MaterialForm) {
    const { fields } = mergeMaterials(base, value, base, articles);
    edit(fields ? { base, version: report?.version ?? 0, value, fields } : undefined);
    save.reset();
    tell("");
  }
  function add(article?: Article) {
    const id = crypto.randomUUID();
    apply({
      ...form,
      lines: [
        ...form.lines,
        {
          id,
          articleId: article?.id ?? "",
          choiceId: null,
          accessories: [],
          amount: "1",
          source: null,
          stage: "estimated",
          note: "",
        },
      ],
    });
    pick(id);
    show("edit");
  }
  function reset() {
    edit(undefined);
    save.reset();
    tell("");
    pick("");
    ask(false);
  }
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>{data.project.name}</strong>
          <Tag>
            {revision
              ? "Archiv · v" + revision
              : report
                ? "Stand v" + report.version
                : "Erster Auszug"}
          </Tag>
          {!canEdit || revision ? <Tag>Nur lesen</Tag> : null}
          {draft ? (
            <Button onClick={() => ask(true)} disabled={save.isPending}>
              Verwerfen
            </Button>
          ) : null}
        </div>
        {!draft && history.length ? (
          <Field
            label="Materialstand öffnen"
            options={[{ label: "Aktueller Stand", value: "" }, ...versionOptions(history)]}
            value={String(revision ?? "")}
            onChange={(e) => {
              choose(e.target.value);
              show("report");
              tell("");
            }}
          />
        ) : null}
      </div>
      <div className="app-eng-actions" role="group" aria-label="Materialansicht">
        {allowed.map(([key, label]) => (
          <Chip key={key} active={visible === key} onClick={() => show(key)}>
            {label}
          </Chip>
        ))}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {draft ? <DraftStatus fields={draft.fields} saving={save.isPending} /> : null}
      {view.isError ? <LoadError error={view.error} onRetry={() => void view.refetch()} /> : null}
      {save.isError ? (
        <p role="alert" className="il-field-error">
          {problemOf(save.error)?.message ?? "Speichern fehlgeschlagen."}
        </p>
      ) : null}
      {draft && !canEdit ? (
        <p role="alert">
          Rechte geändert. Der Entwurf bleibt in diesem Tab, Speichern ist gesperrt.
        </p>
      ) : draft && conflict ? (
        <Reconcile key={report?.id} draft={draft} data={data} apply={apply} />
      ) : null}
      {!draft && !revision && visible === "report" && data.stale > 0 ? (
        <div className="app-eng-actions">
          <span role="status">
            {data.stale} {data.stale === 1 ? "Bezug hat" : "Bezüge haben"} sich geändert. Der
            gespeicherte Auszug zeigt die damaligen Mengen.
          </span>
          {canEdit ? (
            <Button size="sm" onClick={() => show("edit")}>
              Zuordnungen prüfen
            </Button>
          ) : null}
        </div>
      ) : null}
      {issues.length && canEdit && !revision ? (
        <div className="app-eng-actions">
          <span role="status">
            {issues.length} {issues.length === 1 ? "Zuordnung prüfen" : "Zuordnungen prüfen"}.
            Offene Positionen fehlen in der Vorschau.
          </span>
          <Button
            size="sm"
            onClick={() => {
              pick(issues[0]?.lineId ?? "");
              show("edit");
            }}
          >
            Erste offene Position
          </Button>
        </div>
      ) : null}
      {visible === "catalog" ? (
        <ArticlePanel
          hold={() => show("catalog")}
          data={data}
          scope={scope}
          newLine={add}
          disabled={blocked || Boolean(revision)}
          dirty={Boolean(draft)}
        />
      ) : null}
      {visible === "report" ? (
        draft ? (
          <div className="app-eng-stack">
            <div className="app-eng-heading">
              <strong>Vorschau · {form.name || "Entwurf"}</strong>
              <Button variant={conflict ? "secondary" : "primary"} onClick={() => show("edit")}>
                Zuordnungen bearbeiten
              </Button>
            </div>
            <p>Für den Download und den Vergleich zuerst den Entwurf speichern.</p>
            <LocalSheets sheets={[materialDraftSheet(totals)]} />
          </div>
        ) : selected ? (
          <MaterialOutput
            key={String(revision ?? "active") + "/" + selected.version}
            scope={scope}
            report={selected}
            history={history}
            archived={Boolean(revision)}
            disabled={view.isError}
          />
        ) : revision ? (
          <p role="status">Stand wird geladen …</p>
        ) : (
          <>
            {" "}
            <EmptyState
              title="Noch kein Auszug"
              text={
                canEdit
                  ? "Artikel zuordnen und den ersten Stand speichern."
                  : "Es liegt noch kein gespeicherter Stand vor."
              }
            />
            {canEdit ? (
              <div>
                <Button variant="primary" onClick={() => show("catalog")}>
                  Artikelkatalog öffnen
                </Button>
              </div>
            ) : null}
          </>
        )
      ) : null}
      {visible === "edit" ? (
        <>
          <div className="app-eng-heading">
            <fieldset className="app-mat-name" disabled={locked}>
              <Field
                label="Bezeichnung des Stands"
                required
                value={form.name}
                maxLength={120}
                placeholder="z. B. Ausführung"
                dirty={form.name !== base.name}
                onChange={(e) => apply({ ...form, name: e.target.value })}
              />
            </fieldset>
            <div className="app-eng-actions">
              <Button
                disabled={locked || !articles.length || form.lines.length >= 20_000}
                icon="plus"
                onClick={() => add()}
              >
                Zuordnung ergänzen
              </Button>
              <Button
                variant={conflict ? "secondary" : "primary"}
                disabled={
                  locked ||
                  !draft ||
                  Boolean(issues.length) ||
                  !form.name.trim() ||
                  (!report && !form.lines.length)
                }
                onClick={() => {
                  if (draft) {
                    save.mutate(draft);
                  }
                }}
              >
                Alle speichern
              </Button>
            </div>
          </div>
          {!articles.length ? <p>Zuerst einen Artikel im Artikelkatalog freigeben.</p> : null}
          {active ? (
            <div className="app-eng-stack">
              <MaterialPicker
                label={"Position " + lineNo + " von " + form.lines.length}
                value={active.id}
                placeholder="Position wählen"
                options={form.lines.map((l, i) => ({
                  value: l.id,
                  label: [
                    String(i + 1) + ".",
                    failed.has(l.id) ? "Prüfen" : null,
                    l.source?.label ?? stages[l.stage],
                    names.get(l.choiceId ?? l.articleId) ?? "Artikel offen",
                    l.amount,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                }))}
                select={(id) => {
                  if (id) {
                    pick(id);
                  }
                }}
              />
              <MaterialEditor
                key={active.id}
                line={active}
                articles={articles}
                sources={sources}
                base={base.lines.find((l) => l.id === active.id)}
                issue={failed.get(active.id)}
                disabled={locked}
                change={(line) =>
                  apply({ ...form, lines: form.lines.map((l) => (l.id === line.id ? line : l)) })
                }
                remove={() => {
                  apply({ ...form, lines: form.lines.filter((l) => l.id !== active.id) });
                  pick("");
                }}
              />
            </div>
          ) : (
            <p>
              {report && draft
                ? "Beim Speichern entfallen alle Positionen im neuen Stand."
                : "Ergänzen Sie Geräte, Module, offene Planpositionen oder manuelle Mengen."}
            </p>
          )}
        </>
      ) : null}
      {discard ? (
        <Dialog
          open
          title="Materialentwurf verwerfen?"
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
          <p>Alle ungespeicherten Zuordnungen und Änderungen in diesem Tab gehen verloren.</p>
        </Dialog>
      ) : null}
      <UnsavedChangesGuard dirty={Boolean(draft)} formSaving={save.isPending} onDiscard={reset} />
    </>
  );
}
