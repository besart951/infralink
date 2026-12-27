import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { INSPECTION_PAGE, inspectionStates } from "@infralink/domain";
import type { InspectionEntry } from "@infralink/domain";
import { inspectionKey, inspectionsQuery, saveInspection } from "../../api/inspection-queries.ts";
import type { Protocol, SaveRequest } from "../../api/inspection-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Dialog, DraftStatus, Field, Tag } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { getRouteApi } from "@tanstack/react-router";
import { filterQuery } from "./inspection-search.ts";
import type { Filter } from "./InspectionFilters.tsx";
import { InspectionFilters } from "./InspectionFilters.tsx";
import { InspectionRow, when } from "./InspectionRow.tsx";
import { reviewDrafts } from "./inspection-drafts.ts";
import type { Draft } from "./inspection-drafts.ts";
import { saveProtocol } from "./inspection-output.ts";

const route = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section");
type Props = {
  scope: Protocol;
  version: number | undefined;
  choose: (v: number | undefined) => void;
  sources: ReactNode;
};
export function ProtocolView({ scope, version, choose, sources }: Props) {
  const { term = "", category = "", result: resultFilter = "", offset = 0 } = route.useSearch();
  const filter = { q: term, kind: category, state: resultFilter, offset };
  const navigate = route.useNavigate();
  const browse = (selected: Filter) => {
    void navigate({
      search: { ...filterQuery(selected), handoverId: scope.handoverId },
      replace: true,
      resetScroll: false,
    });
  };
  const [validate, check] = useState(false);
  const [drafts, edit] = useState<Array<Draft>>([]);
  const [pending, showPending] = useState(false);
  const [open, expand] = useState("");
  const [discard, confirm] = useState(false);
  const [reading, read] = useState(false);
  const [notice, tell] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const options: Parameters<typeof inspectionsQuery>[1] = {
    offset: filter.offset,
    q: filter.q,
    watch: drafts.map((d) => d.item.key).join(","),
  };
  if (version !== undefined) {
    options.version = version;
  }
  if (filter.kind) {
    options.kind = filter.kind;
  }
  if (filter.state) {
    options.state = filter.state;
  }
  const query = useQuery({
    ...inspectionsQuery(scope, options),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const saving = useMutation({
    gcTime: 0,
    mutationFn: async (body: SaveRequest) => {
      await verifyDraftSession(client, session.data);
      return saveInspection(scope, body);
    },
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: inspectionKey(scope) });
      reset();
      tell(
        "Prüfstand v" +
          result.version +
          " gespeichert · " +
          result.count +
          (result.count === 1 ? " Ergebnis." : " Ergebnisse."),
      );
    },
    onError: () => client.invalidateQueries({ queryKey: inspectionKey(scope) }),
  });
  const download = useMutation({
    mutationFn: async ({ format, selected }: { format: "pdf" | "xlsx"; selected: number }) => {
      const fresh = await client.fetchQuery({
        ...inspectionsQuery(scope, { file: true, version: selected }),
        staleTime: 0,
      });
      return saveProtocol(fresh, format);
    },
  });
  function reset() {
    check(false);
    confirm(false);
    showPending(false);
    edit([]);
    expand("");
    tell("");
    saving.reset();
  }
  function update(key: string, draft: Draft | undefined) {
    tell("");
    saving.reset();
    edit((old) =>
      draft
        ? old.some((d) => d.item.key === key)
          ? old.map((d) => (d.item.key === key ? draft : d))
          : [...old, draft]
        : old.filter((d) => d.item.key !== key),
    );
    if (!draft && drafts.length <= 1) {
      showPending(false);
    }
  }
  const dirty = !!drafts.length;
  const busy = saving.isPending || reading;
  const guard = (
    <UnsavedChangesGuard
      dirty={dirty || reading}
      formSaving={busy}
      allowSamePathNavigation
      onDiscard={reset}
    />
  );
  if (query.isError && (!data || [401, 403, 404].includes(problemOf(query.error)?.status ?? 0))) {
    return (
      <>
        {guard}
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
        {dirty ? <DraftStatus dirty saving={busy} /> : null}
      </>
    );
  }
  if (!data) {
    return (
      <>
        {guard}
        <p role="status">
          {query.isPaused
            ? "Keine Verbindung. Eingaben bleiben in diesem Tab."
            : "Prüfpunkte werden geladen …"}
        </p>
      </>
    );
  }
  const { counts } = data;
  const total = counts.open + counts.failed + counts.passed + counts.blocked;

  const view = reviewDrafts(drafts, data.entries);
  const failed = !!view.conflicts.length || view.tooLarge;
  const items = pending ? drafts.map((d) => d.item) : data.rows;
  const history = new Map<string, Array<InspectionEntry>>();
  for (const entry of data.entries) {
    const rows = history.get(entry.key) ?? [];
    rows.push(entry);
    history.set(entry.key, rows);
  }
  const start = filter.offset;
  const last = Math.min(start + INSPECTION_PAGE, data.total);
  function save() {
    if (!view.invalid) {
      saving.mutate({ changes: view.changes });
      return;
    }
    check(true);
    showEdits();
    requestAnimationFrame(() => {
      const field = anchor.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    });
  }
  function showEdits() {
    showPending(true);
    expand(
      view.invalid?.item.key ?? view.conflicts[0]?.draft.item.key ?? drafts[0]?.item.key ?? "",
    );
    requestAnimationFrame(() => {
      anchor.current?.focus({ preventScroll: true });
      anchor.current?.scrollIntoView({ block: "start" });
    });
  }
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <strong>
          {data.source.name} · v{data.source.version}
        </strong>
        <div className="app-eng-actions">
          <Tag>{data.version ? "Prüfstand v" + data.version : "Ungeprüft"}</Tag>
          {!data.editable ? <Tag>Nur lesen</Tag> : null}
        </div>
      </div>
      <details className="app-inspect-settings">
        <summary>Übergabe, Prüfstand und Export</summary>
        <div className="app-eng-stack">
          <p className="app-inspect-sub">
            {data.source.controllerName} · {data.source.projectName} · {when(data.source.savedAt)} ·{" "}
            {data.source.revisionNumber === null
              ? "Benannte Übergabe"
              : "SPS-Revision " + data.source.revisionNumber}
          </p>
          <fieldset className="app-inspect-options" disabled={busy || dirty || download.isPending}>
            {sources}
            <Field
              label="Prüfstand"
              value={String(version ?? "")}
              onChange={(e) => choose(e.target.value ? Number(e.target.value) : undefined)}
              options={[
                { label: "Aktueller Stand", value: "" },
                ...data.versions.toReversed().map((r) => ({
                  value: String(r.version),
                  label: "v" + r.version + " · " + r.author + " · " + when(r.at),
                })),
                { label: "Ungeprüfte Ausgangsliste", value: "0" },
              ]}
            />
          </fieldset>
          <div className="app-eng-actions">
            {(["pdf", "xlsx"] as const).map((format) => (
              <Button
                key={format}
                disabled={busy || dirty || query.isError || download.isPending}
                onClick={() => download.mutate({ format, selected: data.version })}
              >
                {format === "pdf" ? "PDF" : "Excel"} herunterladen
              </Button>
            ))}
          </div>
        </div>
      </details>
      <div className="app-inspect-summary">
        <strong>
          {total - counts.open} von {total} geprüft
        </strong>
        <progress value={total - counts.open} max={total || 1} aria-label="Prüffortschritt" />
        <span>{counts.open} ungeprüft</span>
        <span>{counts.passed} bestanden</span>
        <span>{counts.failed} nicht bestanden</span>
        <span>{counts.blocked} blockiert</span>
      </div>
      {download.isError ? (
        <p role="alert">
          {problemOf(download.error)?.message ?? "Ausgabe fehlgeschlagen. Bitte erneut versuchen."}
        </p>
      ) : null}
      {download.isPending ? <p role="status">Prüfstand wird exportiert …</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      <div className="app-eng-stack" ref={anchor} tabIndex={-1}>
        {pending ? (
          <div className="app-eng-heading">
            <strong>Offene Eingaben · {drafts.length}</strong>
            <Button onClick={() => showPending(false)} disabled={busy}>
              Zur Prüfliste
            </Button>
          </div>
        ) : (
          <>
            <fieldset disabled={busy} className="app-inspect-options">
              <InspectionFilters
                filter={filter}
                onChange={(next) => {
                  expand("");
                  browse(next);
                }}
              />
            </fieldset>
            <div className="app-eng-heading">
              <span role="status">
                {query.isPlaceholderData
                  ? "Prüfliste wird aktualisiert …"
                  : data.total > start
                    ? start + 1 + "–" + last + " von " + data.total
                    : "Keine weiteren Prüfpunkte"}
              </span>
              <div className="app-eng-actions">
                <Button
                  onClick={() => {
                    browse({ ...filter, offset: Math.max(0, start - INSPECTION_PAGE) });
                    expand("");
                  }}
                  disabled={busy || start === 0}
                >
                  Zurück
                </Button>
                <Button
                  onClick={() => {
                    browse({ ...filter, offset: last });
                    expand("");
                  }}
                  disabled={busy || last >= data.total || query.isPlaceholderData}
                >
                  Weiter
                </Button>
              </div>
            </div>
          </>
        )}
        {view.conflicts.map(({ draft, current }) => (
          <div key={draft.item.key} role="alert" className="app-eng-stack app-inspect-conflict">
            <strong>Gleichzeitig geprüft · {draft.item.label}</strong>
            <p>
              Gespeichert · v{current.version} · {current.author} ·{" "}
              {inspectionStates[current.outcome]} · {current.note}
            </p>
            <p>
              Eigene Eingabe · {draft.outcome ? inspectionStates[draft.outcome] : "Ergebnis offen"}{" "}
              · {draft.note}
            </p>
            <div className="app-eng-actions">
              <Button disabled={busy} onClick={() => update(draft.item.key, undefined)}>
                Gespeichertes behalten
              </Button>
              <Button
                disabled={busy}
                onClick={() => update(draft.item.key, { ...draft, previous: current.version })}
              >
                Als Nachprüfung vormerken
              </Button>
            </div>
          </div>
        ))}
        <ul className="app-inspect-list" aria-label="Prüfpunkte" aria-busy={query.isFetching}>
          {items.map((item) => {
            const draft = drafts.find((d) => d.item.key === item.key);
            return (
              <InspectionRow
                key={item.key}
                scope={scope}
                item={item}
                visits={history.get(item.key) ?? []}
                draft={draft}
                open={open === item.key}
                toggle={() => expand(open === item.key ? "" : item.key)}
                change={(d) => update(item.key, d)}
                editable={data.editable && (!!draft || drafts.length < INSPECTION_PAGE)}
                busy={busy}
                processing={read}
                validate={validate}
              />
            );
          })}
        </ul>
      </div>
      {reading ? <p role="status">Foto wird verkleinert …</p> : null}
      {data.editable || dirty ? (
        <div className="app-inspect-save">
          <DraftStatus fields={view.fields} saving={saving.isPending} />
          {saving.isError ? (
            <p role="alert">
              {problemOf(saving.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen."}
            </p>
          ) : null}
          {view.tooLarge ? (
            <p role="alert">
              Fotos sind zusammen zu gross. Bitte einzelne Fotos entfernen und später als
              Nachprüfung ergänzen.
            </p>
          ) : null}
          {validate && view.invalid ? (
            <p role="status">
              {view.invalid.outcome ? "Bitte Kommentar ergänzen." : "Bitte Ergebnis wählen."}
            </p>
          ) : null}
          {drafts.length === INSPECTION_PAGE ? (
            <p>Vor weiteren Prüfungen diesen Stand speichern.</p>
          ) : null}
          {dirty ? (
            <div className="app-eng-actions">
              <Button disabled={busy} onClick={showEdits}>
                Eingaben ({drafts.length})
              </Button>
              <Button disabled={busy} onClick={() => confirm(true)}>
                Verwerfen
              </Button>
              <Button
                variant="primary"
                disabled={
                  busy || failed || !data.editable || query.isError || query.isPlaceholderData
                }
                onClick={save}
              >
                Alle speichern
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {guard}
      {discard ? (
        <Dialog
          open
          title="Prüfergebnisse verwerfen?"
          onRequestClose={() => confirm(false)}
          footer={
            <>
              <Button variant="danger" onClick={reset}>
                Entwurf verwerfen
              </Button>
              <Button variant="primary" onClick={() => confirm(false)}>
                Weiter prüfen
              </Button>
            </>
          }
        >
          <p>Die {drafts.length} offenen Eingaben samt Fotos gehen verloren.</p>
        </Dialog>
      ) : null}
    </div>
  );
}
