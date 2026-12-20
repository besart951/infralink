import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import type { DeviceSummaryDto } from "../../api/device-queries.ts";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import { problemOf } from "../../api/problem.ts";
import type {
  CommentDto,
  ComparisonDto,
  DeviationDto,
  HistoryTarget,
  ReviewStateDto,
} from "../../api/review-queries.ts";
import {
  commentsQuery,
  comparisonQuery,
  historyQuery,
  reviewKey,
  reviewsKey,
} from "../../api/review-queries.ts";
import { Button, Chip, EmptyState, Field, Flag, Tag } from "../../design-system/index.ts";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { changeDetails } from "../project-templates/ProjectTemplatesDialog.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { ExportButton } from "../../exports/ExportButton.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import {
  dateTimeText,
  fieldLabel,
  historyChanges,
  openDeviationSummary,
  historyLabel,
  statusLabel,
  valueText,
} from "./review-labels.ts";
import type { ReviewTarget } from "./ReviewFindings.tsx";
import { ReviewFindings } from "./ReviewFindings.tsx";

type Section = "findings" | "deviations" | "comments" | "revisions" | "history";

/** Kommentarziel aus einer Zeile, z. B. einer Abweichung (FA-705). */
type CommentTarget = {
  readonly fieldDeviceId?: string;
  readonly bacnetObjectId?: string;
  readonly label: string;
};

type HistoryView = { readonly target: HistoryTarget; readonly label: string };

const ROW_LIMIT = 200;

function failure(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/**
 * Prüfansicht eines Controllers (Pflichtenheft 4.7): Prüfbericht, Abweichungen bestätigen (PR-18), Kommentare
 * (FA-705), Revisionen vergleichen und exportieren (FA-703), Änderungshistorie (FA-704).
 */
export function ReviewPanel({
  away = false,
  onOpen,
  id,
  tenantId,
  controllerId,
  state,
  devices,
}: {
  readonly away?: boolean;
  readonly onOpen?: (target: ReviewTarget) => void;
  readonly id: string;
  readonly tenantId: string;
  readonly controllerId: string;
  readonly state: ReviewStateDto;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
}) {
  const [section, setSection] = useState<Section>("findings");
  const [commentTarget, setCommentTarget] = useState<CommentTarget>();
  const [history, setHistory] = useState<HistoryView>();
  const { total: openDeviations, details } = openDeviationSummary(state);
  const sections: ReadonlyArray<readonly [Section, string]> = [
    ["findings", `Prüfbericht (${state.findings.length})`],
    ["deviations", `Abweichungen (${openDeviations} offen)`],
    ["comments", `Kommentare (${state.openComments} offen)`],
    ["revisions", `Revisionen (${state.revisions.length})`],
    ...(state.canReadHistory ? [["history", "Historie"] as const] : []),
  ];
  return (
    <section hidden={away} id={id} className="app-review" aria-label="Prüfansicht">
      <div className="app-chips" role="group" aria-label="Bereich der Prüfansicht">
        {sections.map(([key, label]) => (
          <Chip key={key} active={section === key} onClick={() => setSection(key)}>
            {label}
          </Chip>
        ))}
      </div>
      {section === "findings" ? (
        <ReviewFindings
          findings={state.findings}
          devices={devices}
          templates={state.projectTemplates}
          away={away}
          onOpen={onOpen}
          renderTemplate={(template) => (
            <ProjectTemplateDeviations
              tenantId={tenantId}
              state={{ ...state, projectTemplates: [template] }}
            />
          )}
        />
      ) : null}
      {section === "deviations" ? <p>Offen · {details}</p> : null}
      {section === "deviations" && state.projectTemplates.length > 0 ? (
        <ProjectTemplateDeviations tenantId={tenantId} state={state} />
      ) : null}
      {section === "deviations" ? (
        <Deviations
          tenantId={tenantId}
          controllerId={controllerId}
          state={state}
          onComment={(entry) => {
            setCommentTarget({
              bacnetObjectId: entry.objectId,
              label: entry.objectName,
            });
            setSection("comments");
          }}
          onHistory={(entry) => {
            setHistory({ target: { kind: "object", id: entry.objectId }, label: entry.objectName });
            setSection("history");
          }}
        />
      ) : null}
      {section === "comments" ? (
        <Comments
          tenantId={tenantId}
          controllerId={controllerId}
          canComment={state.canComment}
          devices={devices}
          preset={commentTarget}
          onPresetUsed={() => setCommentTarget(undefined)}
        />
      ) : null}
      {section === "revisions" ? (
        <Revisions tenantId={tenantId} controllerId={controllerId} state={state} />
      ) : null}
      {section === "history" && state.canReadHistory ? (
        <History
          tenantId={tenantId}
          controllerId={controllerId}
          view={history ?? { target: { kind: "controller", id: controllerId }, label: "" }}
          devices={devices}
          onSelect={setHistory}
        />
      ) : null}
    </section>
  );
}

/**
 * Projektvorlagen der Geräte: einmal pro Variante zu bestätigen, nicht pro Gerät (PR-18, geklärt am 9.12.2026).
 */
function ProjectTemplateDeviations({
  tenantId,
  state,
}: {
  readonly tenantId: string;
  readonly state: ReviewStateDto;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const confirm = useMutation({
    mutationFn: async (template: ReviewStateDto["projectTemplates"][number]) =>
      unwrap(
        await api.POST("/project-templates/{id}/confirm", {
          params: { path: { id: template.id }, header: tenantHeader(tenantId) },
          body: { version: template.version },
        }),
      ),
    onSuccess: async (template) => {
      await queryClient.invalidateQueries({ queryKey: reviewsKey(tenantId) });
      notify(`${template.label} bestätigt`, "ok");
    },
    onError: (error) => notify(failure(error), "bad"),
  });
  return (
    <TableScroll label="Projektvorlagen">
      <table className="il-table app-table">
        <caption className="il-panel-label">Projektvorlagen</caption>
        <thead>
          <tr>
            <th scope="col">Variante</th>
            <th scope="col">Unterschied zur Katalogvorlage</th>
            <th scope="col">Geräte</th>
            <th scope="col">Status</th>
            {state.canConfirmTemplates ? (
              <th scope="col">
                <span className="il-visually-hidden">Aktion</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {state.projectTemplates.map((template) => (
            <tr key={template.id}>
              <td>
                <span className="il-mono">{template.label}</span> {template.title}
              </td>
              <td>{changeDetails(template.changes) || "wie Katalog"}</td>
              <td>
                {template.deviceCount}
                {template.olderDeviceCount === 0 ? null : (
                  <span className="app-row-issue il-field-hint">
                    {template.olderDeviceCount} auf älterer Revision: Update übernehmen (FA-405)
                  </span>
                )}
              </td>
              <td>
                <Tag>
                  {template.status === "confirmed"
                    ? `bestätigt (Rev. ${template.confirmedRevision ?? template.revision})`
                    : `offen (Rev. ${template.revision})`}
                </Tag>
              </td>
              {state.canConfirmTemplates ? (
                <td>
                  {template.status === "open" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${template.label} bestätigen`}
                      disabled={confirm.isPending}
                      onClick={() => confirm.mutate(template)}
                    >
                      Bestätigen
                    </Button>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function Deviations({
  tenantId,
  controllerId,
  state,
  onComment,
  onHistory,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly state: ReviewStateDto;
  readonly onComment: (entry: DeviationDto) => void;
  readonly onHistory: (entry: DeviationDto) => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const rows = state.deviations.filter((entry) => !onlyOpen || !entry.confirmed);
  const open = state.deviations.filter((entry) => !entry.confirmed);
  // Bestätigt wird nur, was angezeigt ist: jede Abweichung einzeln gesehen (PR-18).
  const visibleOpen = rows.slice(0, ROW_LIMIT).filter((entry) => !entry.confirmed);
  const confirm = useMutation({
    mutationFn: async (items: ReadonlyArray<DeviationDto>) =>
      unwrap(
        await api.POST("/controllers/{id}/deviation-confirmations", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body: { items: items.map((entry) => ({ objectId: entry.objectId, field: entry.field })) },
        }),
      ),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: reviewKey(tenantId, controllerId) });
      notify(`${result.confirmed} Abweichung${result.confirmed === 1 ? "" : "en"} bestätigt`, "ok");
    },
    onError: (error: unknown) => notify(failure(error), "bad"),
  });
  if (state.deviations.length === 0) {
    return <EmptyState title="Keine Abweichungen" text="Alle Objekte entsprechen ihrer Vorlage." />;
  }
  return (
    <>
      <div className="app-list-toolbar">
        <div className="app-chips" role="group" aria-label="Abweichungen filtern">
          <Chip active={onlyOpen} onClick={() => setOnlyOpen(true)}>
            Offen ({open.length})
          </Chip>
          <Chip active={!onlyOpen} onClick={() => setOnlyOpen(false)}>
            Alle ({state.deviations.length})
          </Chip>
        </div>
        {state.canConfirm && visibleOpen.length > 0 ? (
          <Button
            variant="primary"
            size="sm"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(visibleOpen)}
          >
            {visibleOpen.length === 1
              ? "Angezeigte Abweichung bestätigen"
              : `Angezeigte ${visibleOpen.length} bestätigen`}
          </Button>
        ) : null}
      </div>
      {state.canConfirm ? null : (
        <p className="app-review-note">
          Bestätigen kann die Bauherrschaft, solange der Controller in Prüfung ist (PR-18).
        </p>
      )}
      <div className="app-table-scroll">
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Object Name</th>
              <th scope="col">Feld</th>
              <th scope="col">Wert</th>
              <th scope="col">Stand</th>
              <th scope="col">
                <span className="il-visually-hidden">Aktionen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, ROW_LIMIT).map((entry) => (
              <tr key={`${entry.objectId}:${entry.field}`}>
                <td className="il-mono">{entry.objectName}</td>
                <td>{fieldLabel(entry.field)}</td>
                <td>{valueText(entry.display)}</td>
                <td>{entry.confirmed ? "bestätigt" : <Flag kind="deviation">offen</Flag>}</td>
                <td>
                  <div className="app-actions">
                    {state.canConfirm && !entry.confirmed ? (
                      <Button
                        size="sm"
                        disabled={confirm.isPending}
                        aria-label={`${fieldLabel(entry.field)} von ${entry.objectName} bestätigen`}
                        onClick={() => confirm.mutate([entry])}
                      >
                        Bestätigen
                      </Button>
                    ) : null}
                    {state.canComment ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${entry.objectName} kommentieren`}
                        onClick={() => onComment(entry)}
                      >
                        Kommentieren
                      </Button>
                    ) : null}
                    {state.canReadHistory ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Historie von ${entry.objectName}`}
                        onClick={() => onHistory(entry)}
                      >
                        Historie
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROW_LIMIT ? (
        <p className="app-review-note">
          {ROW_LIMIT} von {rows.length} angezeigt. Bestätigen Sie zuerst diese, dann erscheinen die
          nächsten.
        </p>
      ) : null}
    </>
  );
}

const CONTROLLER_TARGET = "controller";
const WHOLE_DEVICE = "device";

function Comments({
  tenantId,
  controllerId,
  canComment,
  devices,
  preset,
  onPresetUsed,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly canComment: boolean;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
  readonly preset: CommentTarget | undefined;
  readonly onPresetUsed: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const comments = useQuery(commentsQuery(tenantId, controllerId));
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [device, setDevice] = useState(CONTROLLER_TARGET);
  const [object, setObject] = useState(WHOLE_DEVICE);
  const [text, setText] = useState("");
  const detail = useQuery({
    ...deviceDetailQuery(tenantId, controllerId, device),
    enabled: preset === undefined && device !== CONTROLLER_TARGET,
  });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: reviewKey(tenantId, controllerId) });
  const add = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/controllers/{id}/comments", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body: {
            text: text.trim(),
            bacnetObjectId:
              preset?.bacnetObjectId ??
              (device === CONTROLLER_TARGET || object === WHOLE_DEVICE ? undefined : object),
            fieldDeviceId:
              preset === undefined && device !== CONTROLLER_TARGET ? device : preset?.fieldDeviceId,
          },
        }),
      ),
    onSuccess: async () => {
      setText("");
      onPresetUsed();
      await invalidate();
      notify("Kommentar gespeichert", "ok");
    },
  });
  const setStatus = useMutation({
    mutationFn: async (comment: CommentDto) =>
      unwrap(
        await api.PATCH("/comments/{id}", {
          params: { path: { id: comment.id }, header: tenantHeader(tenantId) },
          body: { status: comment.status === "open" ? "done" : "open", version: comment.version },
        }),
      ),
    onSuccess: invalidate,
    onError: (error: unknown) => notify(failure(error), "bad"),
  });
  const list = (comments.data ?? []).filter((comment) => !onlyOpen || comment.status === "open");
  return (
    <>
      {canComment ? (
        <form
          className="app-review-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() !== "") {
              add.mutate();
            }
          }}
        >
          {preset === undefined ? (
            <>
              <Field
                label="Bezug"
                value={device}
                onChange={(event) => {
                  setDevice(event.target.value);
                  setObject(WHOLE_DEVICE);
                }}
                options={[
                  { value: CONTROLLER_TARGET, label: "Controller" },
                  ...devices.map((entry) => ({ value: entry.id, label: entry.name })),
                ]}
              />
              {device === CONTROLLER_TARGET ? null : (
                <Field
                  label="Objekt"
                  value={object}
                  onChange={(event) => setObject(event.target.value)}
                  options={[
                    { value: WHOLE_DEVICE, label: "Ganzes Feldgerät" },
                    ...(detail.data?.objects ?? []).map((entry) => ({
                      value: entry.id,
                      label: entry.objectName,
                    })),
                  ]}
                />
              )}
            </>
          ) : (
            <p className="app-review-preset">
              Bezug: <span className="il-mono">{preset.label}</span>{" "}
              <Button size="sm" variant="ghost" onClick={onPresetUsed}>
                Ändern
              </Button>
            </p>
          )}
          <Field
            label="Kommentar"
            value={text}
            maxLength={2000}
            required
            onChange={(event) => setText(event.target.value)}
            error={add.isError ? failure(add.error) : undefined}
          />
          <Button type="submit" variant="primary" disabled={add.isPending || text.trim() === ""}>
            Kommentieren
          </Button>
        </form>
      ) : null}
      <div className="app-chips" role="group" aria-label="Kommentare filtern">
        <Chip active={onlyOpen} onClick={() => setOnlyOpen(true)}>
          Offen
        </Chip>
        <Chip active={!onlyOpen} onClick={() => setOnlyOpen(false)}>
          Alle
        </Chip>
      </div>
      {comments.isError ? (
        <LoadError error={comments.error} onRetry={() => void comments.refetch()} />
      ) : comments.isPending || (comments.isFetching && list.length === 0) ? (
        <p className="app-note" role="status">
          Kommentare werden geladen …
        </p>
      ) : list.length === 0 ? (
        <EmptyState title={onlyOpen ? "Keine offenen Kommentare" : "Keine Kommentare"} />
      ) : (
        <ul className="app-review-comments">
          {list.map((comment) => (
            <li key={comment.id} data-status={comment.status}>
              <p className="app-review-comment-head">
                <span className="il-mono">
                  {comment.targetName === "" ? "Controller" : comment.targetName}
                </span>
                <span>
                  {comment.authorName}, {dateTimeText(comment.createdAt)}
                </span>
              </p>
              <p>{comment.text}</p>
              <p className="app-review-comment-foot">
                {comment.status === "done"
                  ? `Erledigt${comment.resolvedByName === null ? "" : ` von ${comment.resolvedByName}`}`
                  : "Offen"}
                {canComment ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={setStatus.isPending}
                    onClick={() => setStatus.mutate(comment)}
                  >
                    {comment.status === "open" ? "Erledigt" : "Wieder öffnen"}
                  </Button>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const CURRENT = "current";

async function downloadCsv(tenantId: string, revisionId: string): Promise<void> {
  const file = unwrap(
    await api.GET("/revisions/{id}/export.csv", {
      params: { path: { id: revisionId }, header: tenantHeader(tenantId) },
    }),
  );
  // Mit BOM erkennt Excel UTF-8 (Pflichtenheft 6.5).
  const url = URL.createObjectURL(
    new Blob([`﻿${file.content}`], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  link.click();
  // Sofortiges Freigeben kann den Download in manchen Browsern abbrechen.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Revisions({
  tenantId,
  controllerId,
  state,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly state: ReviewStateDto;
}) {
  const notify = useNotify();
  const latest = state.revisions.at(-1);
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState(CURRENT);
  const fromId = from ?? latest?.id;
  const comparison = useQuery({
    ...comparisonQuery(tenantId, controllerId, fromId ?? "", to === CURRENT ? undefined : to),
    enabled: fromId !== undefined,
  });
  if (latest === undefined) {
    return (
      <EmptyState
        title="Noch keine Revision"
        text="Freigabe und Abnahme halten den Stand als benannte Revision fest."
      />
    );
  }
  const options = state.revisions.map((revision) => ({ value: revision.id, label: revision.name }));
  return (
    <>
      <div className="app-table-scroll">
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Revision</th>
              <th scope="col">Status</th>
              <th scope="col">Festgehalten</th>
              <th scope="col">Objekte</th>
              <th scope="col">
                <span className="il-visually-hidden">Export</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {state.revisions.toReversed().map((revision) => (
              <tr key={revision.id}>
                <td>{revision.name}</td>
                <td>{statusLabel(revision.status)}</td>
                <td>{dateTimeText(revision.createdAt)}</td>
                <td>{revision.objectCount}</td>
                <td>
                  <div className="app-actions">
                    {revision.b5Exportable ? (
                      <ExportButton
                        tenantId={tenantId}
                        label="B5"
                        accessibleName={`B5 ${revision.name}`}
                        variant="ghost"
                        request={async () =>
                          unwrap(
                            await api.POST("/revisions/{id}/exports", {
                              params: { path: { id: revision.id }, header: tenantHeader(tenantId) },
                              body: { kind: "b5-xlsx" },
                            }),
                          )
                        }
                      />
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`CSV ${revision.name}`}
                      onClick={() =>
                        void downloadCsv(tenantId, revision.id).catch((error: unknown) =>
                          notify(failure(error), "bad"),
                        )
                      }
                    >
                      CSV
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="app-review-compare">
        <Field
          label="Vergleichen von"
          value={fromId}
          onChange={(event) => setFrom(event.target.value)}
          options={options}
        />
        <Field
          label="mit"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          options={[{ value: CURRENT, label: "Aktueller Stand" }, ...options]}
        />
      </div>
      {comparison.isError ? (
        <LoadError error={comparison.error} onRetry={() => void comparison.refetch()} />
      ) : comparison.data === undefined ? null : (
        <ComparisonView comparison={comparison.data} />
      )}
    </>
  );
}

type ComparisonRow = {
  readonly key: string;
  readonly name: string;
  readonly kind: "hinzugefügt" | "entfernt" | "geändert";
  readonly detail: string;
};

function comparisonRows(comparison: ComparisonDto): ReadonlyArray<ComparisonRow> {
  return [
    ...comparison.added.map((object) => ({
      key: `a:${object.id}`,
      name: object.objectName,
      kind: "hinzugefügt" as const,
      detail: object.description,
    })),
    ...comparison.removed.map((object) => ({
      key: `r:${object.id}`,
      name: object.objectName,
      kind: "entfernt" as const,
      detail: object.description,
    })),
    ...comparison.changed.map((entry) => ({
      key: `c:${entry.after.id}`,
      name: entry.after.objectName,
      kind: "geändert" as const,
      detail: entry.changes
        .map(
          (change) =>
            `${fieldLabel(change.field)}: ${valueText(change.from)} → ${valueText(change.to)}`,
        )
        .join("; "),
    })),
  ];
}

/** Hinzugefügte, entfernte und geänderte Objekte (FA-703). */
function ComparisonView({ comparison }: { readonly comparison: ComparisonDto }) {
  const rows = comparisonRows(comparison);
  return (
    <>
      <p className="app-review-summary" role="status">
        {comparison.from.name} → {comparison.to.name}: {comparison.added.length} hinzugefügt,{" "}
        {comparison.removed.length} entfernt, {comparison.changed.length} geändert
      </p>
      {rows.length === 0 ? null : (
        <div className="app-table-scroll">
          <table className="il-table app-table">
            <thead>
              <tr>
                <th scope="col">Object Name</th>
                <th scope="col">Änderung</th>
                <th scope="col">Einzelheiten</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, ROW_LIMIT).map((row) => (
                <tr key={row.key} data-kind={row.kind}>
                  <td className="il-mono">{row.name}</td>
                  <td>{row.kind}</td>
                  <td>{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > ROW_LIMIT ? (
        <p className="app-review-note">
          {ROW_LIMIT} von {rows.length} angezeigt; die CSV-Exporte enthalten alle Objekte.
        </p>
      ) : null}
    </>
  );
}

/** Änderungshistorie mit Wer, Wann, Alt, Neu (FA-704). */
function History({
  tenantId,
  controllerId,
  view,
  devices,
  onSelect,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly view: HistoryView;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
  readonly onSelect: (view: HistoryView | undefined) => void;
}) {
  const history = useQuery(historyQuery(tenantId, controllerId, view.target));
  const selected = view.target.kind === "controller" ? CONTROLLER_TARGET : view.target.id;
  return (
    <>
      {view.target.kind === "object" ? (
        <p className="app-review-preset">
          Objekt <span className="il-mono">{view.label}</span>{" "}
          <Button size="sm" variant="ghost" onClick={() => onSelect(undefined)}>
            Zurück zum Controller
          </Button>
        </p>
      ) : (
        <Field
          label="Historie von"
          value={selected}
          onChange={(event) => {
            const value = event.target.value;
            const device = devices.find((entry) => entry.id === value);
            onSelect(
              device === undefined
                ? undefined
                : { target: { kind: "field-device", id: device.id }, label: device.name },
            );
          }}
          options={[
            { value: CONTROLLER_TARGET, label: "Controller" },
            ...devices.map((entry) => ({ value: entry.id, label: entry.name })),
          ]}
        />
      )}
      {view.target.kind === "field-device" ? (
        <DeviceObjectPicker
          tenantId={tenantId}
          controllerId={controllerId}
          deviceId={view.target.id}
          onSelect={onSelect}
        />
      ) : null}
      {history.isError ? (
        <LoadError error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data === undefined ? (
        <EmptyState title="Wird geladen …" />
      ) : history.data.entries.length === 0 ? (
        <EmptyState title="Keine Einträge" />
      ) : (
        <>
          <div className="app-table-scroll">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Wann</th>
                  <th scope="col">Wer</th>
                  <th scope="col">Was</th>
                  <th scope="col">Alt → Neu</th>
                </tr>
              </thead>
              <tbody>
                {history.data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{dateTimeText(entry.at)}</td>
                    <td>{entry.actorName ?? "System"}</td>
                    <td>{historyLabel(entry.entity, entry.operation)}</td>
                    <td>{historyChanges(entry.oldValues, entry.newValues)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {history.data.truncated ? (
            <p className="app-review-note">Die neuesten {history.data.entries.length} Einträge.</p>
          ) : null}
        </>
      )}
    </>
  );
}

/** Historie eines einzelnen Objekts des gewählten Feldgeräts (FA-704). */
function DeviceObjectPicker({
  tenantId,
  controllerId,
  deviceId,
  onSelect,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly deviceId: string;
  readonly onSelect: (view: HistoryView | undefined) => void;
}) {
  const detail = useQuery(deviceDetailQuery(tenantId, controllerId, deviceId));
  return (
    <Field
      label="Objekt"
      value={WHOLE_DEVICE}
      onChange={(event) => {
        const object = detail.data?.objects.find((entry) => entry.id === event.target.value);
        if (object !== undefined) {
          onSelect({ target: { kind: "object", id: object.id }, label: object.objectName });
        }
      }}
      options={[
        { value: WHOLE_DEVICE, label: "Ganzes Feldgerät" },
        ...(detail.data?.objects ?? []).map((entry) => ({
          value: entry.id,
          label: entry.objectName,
        })),
      ]}
    />
  );
}
