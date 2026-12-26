import type { PlanPoint, PlanPosition, Schematic } from "@infralink/domain";
import { mergePlan, planDelta, outlineArea, PLAN_LIMITS } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import type { PlanData, PlanScope } from "../../api/plan-queries.ts";
import { original, planKey, planQuery, savePlan } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Dialog, DraftStatus, Tag } from "../../design-system/index.ts";
import type { FormState } from "../../drafts/DraftFormDialog.tsx";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import { openPdf } from "./pdf-loader.ts";
import type { FieldState, Selection } from "./plan-edit.ts";
import {
  focusRegion,
  newPosition,
  newRoom,
  newZone,
  planValidation,
  replaceItem,
  itemCount,
} from "./plan-edit.ts";
import { PlanNavigator } from "./PlanNavigator.tsx";
import { PlanProperties } from "./PlanProperties.tsx";
import type { MarkMode } from "./PlanSheet.tsx";
import { PlanSheet } from "./PlanSheet.tsx";
import { PlanAssignment, PlanUnlink } from "./PlanAssignment.tsx";
import { PlanHistory, ResolvePlan } from "./PlanReview.tsx";
import { PlanOutput } from "./PlanOutput.tsx";
import "./plans.css";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/plaene/$planId");

export function PlanEditorPage() {
  const scope = route.useParams();
  const query = useQuery(planQuery(scope));
  const [attempt, retry] = useState(0);
  if (!query.data || [403, 404].includes(problemOf(query.error)?.status ?? 0)) {
    return query.isError ? (
      <LoadError error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <p role="status">Plan wird geladen …</p>
    );
  }
  return (
    <DocumentView
      key={scope.planId + attempt}
      scope={scope}
      data={query.data}
      retry={() => retry(attempt + 1)}
    />
  );
}

type PageProps = { readonly scope: PlanScope; readonly data: PlanData };

function DocumentView({ scope, data, retry }: PageProps & { readonly retry: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const { tenantId, projectId, planId } = scope;
  useEffect(() => {
    const abort = new AbortController();
    let task: ReturnType<typeof openPdf> | undefined;
    void original({ tenantId, projectId, planId }, abort.signal)
      .then(async (bytes) => {
        if (abort.signal.aborted) {
          return;
        }
        task = openPdf(bytes);
        const pdf = await task.promise;
        if (!abort.signal.aborted) {
          setDoc(pdf);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setFailed(true);
        }
      });
    return () => {
      abort.abort();
      void task?.destroy();
    };
  }, [tenantId, projectId, planId]);
  if (failed) {
    return (
      <div className="app-view">
        <p role="alert">PDF konnte nicht geöffnet werden.</p>
        <Button onClick={retry}>Erneut laden</Button>
        <Link to="/m/$tenantId/projekte/$projectId/plaene" params={{ tenantId, projectId }}>
          Zurück zu den Plänen
        </Link>
      </div>
    );
  }
  return doc ? (
    <Editor data={data} scope={scope} pdf={doc} />
  ) : (
    <p role="status">PDF wird geöffnet …</p>
  );
}

type Draft = {
  readonly base: number;
  readonly original: Schematic;
  readonly changes: ReadonlySet<string>;
  readonly fields: ReadonlySet<string>;
  readonly drawing: Schematic;
};
type Assignment = { readonly position: PlanPosition; readonly version: number };

function Editor({ scope, data, pdf }: PageProps & { readonly pdf: PDFDocumentProxy }) {
  const { tenantId, projectId } = scope;
  const [draft, setDraft] = useState<Draft>();
  const [selection, setSelection] = useState<Selection>({ kind: "overview" });
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [marks, setMarks] = useState(true);
  const [mode, setMode] = useState<MarkMode & Pick<Draft, "base" | "original">>();
  const [comparing, setComparing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [leaveOutline, setLeaveOutline] = useState<{ next: Selection; targetPage?: number }>();
  const [assignment, setAssignment] = useState<Assignment>();
  const [removal, setRemoval] = useState<
    Assignment & { readonly reference: string; readonly name: string | null }
  >();
  const [form, setForm] = useState<FormState>();
  const [exporting, setExporting] = useState(false);
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const notify = useNotify();
  const drawing = draft?.drawing ?? mode?.original ?? data.drawing;
  const baseVersion = draft?.base ?? mode?.base ?? data.version;
  const originalDrawing = draft?.original ?? mode?.original ?? data.drawing;
  function begin(action: MarkMode) {
    setMode({ ...action, base: baseVersion, original: originalDrawing });
  }
  const dirty = !!draft;
  const save = useMutation({
    mutationFn: async (local: Draft) => {
      await verifyDraftSession(client, session.data);
      return savePlan(scope, local.base, local.drawing);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: planKey(scope) });
      setDraft(undefined);
      notify("Plan «" + data.fileName + "» gespeichert.", "ok");
    },
    onError: async (error) => {
      if (problemOf(error)?.status === 409) {
        await client.invalidateQueries({ queryKey: planKey(scope) });
      }
    },
  });
  const conflict = draft !== undefined && draft.base !== data.version && !save.isPending;
  const editable = data.canEdit && !save.isPending;
  const validation = dirty ? planValidation(drawing) : null;
  function change(next: Schematic) {
    if (editable) {
      save.reset();
      const { rows, keys } = planDelta(originalDrawing, next);
      setDraft(
        rows.size
          ? {
              base: baseVersion,
              original: originalDrawing,
              changes: rows,
              fields: keys,
              drawing: next,
            }
          : undefined,
      );
    }
  }
  function resolve(next: Schematic) {
    if (!editable) {
      return;
    }
    const { rows, keys } = planDelta(data.drawing, next);
    setComparing(false);
    if (!rows.size) {
      reset();
      return;
    }
    const merged = {
      base: data.version,
      original: data.drawing,
      changes: rows,
      fields: keys,
      drawing: next,
    };
    setDraft(merged);
    save.mutate(merged);
  }
  function select(next: Selection) {
    setSelection(next);
    setMode(undefined);
    if (next.kind === "overview") {
      return;
    }
    setMarks(true);
    const roomId =
      next.kind === "zone" ? drawing.zones.find((z) => z.id === next.id)?.roomId : next.id;
    const target =
      next.kind === "position"
        ? drawing.positions.find((p) => p.id === next.id)?.page
        : (drawing.rooms.find((r) => r.id === roomId)?.page ??
          drawing.positions.find((p) => p.zoneId === next.id)?.page);
    if (target) {
      setPage(target);
    }
  }
  function requestSelection(next: Selection, targetPage?: number) {
    if (mode?.kind === "room" && mode.points.length > 0) {
      setLeaveOutline({ next, targetPage });
      return;
    }
    select(next);
    if (targetPage !== undefined) {
      setPage(targetPage);
    }
  }
  function addRoom() {
    const room = newRoom(page, []);
    change({ ...drawing, rooms: [...drawing.rooms, room] });
    select({ kind: "room", id: room.id });
  }
  function addZone() {
    const zone = newZone();
    change({ ...drawing, zones: [...drawing.zones, zone] });
    select({ kind: "zone", id: zone.id });
  }
  function move(id: string, point: PlanPoint) {
    const p = drawing.positions.find((row) => row.id === id);
    if (!p) {
      return;
    }
    change({ ...drawing, positions: replaceItem(drawing.positions, { ...p, ...point }) });
    select({ kind: "position", id: p.id });
  }
  function mark(point: PlanPoint) {
    if (!mode || !editable) {
      return;
    }
    switch (mode.kind) {
      case "position": {
        const p = newPosition(page, point);
        change({ ...drawing, positions: [...drawing.positions, p] });
        select({ kind: "position", id: p.id });
        break;
      }
      case "move": {
        move(mode.id, point);
        break;
      }
      case "room":
        if (mode.points.length < PLAN_LIMITS.outline) {
          setMode({ ...mode, points: [...mode.points, point] });
        }
        break;
      default:
        mode satisfies never;
    }
  }
  function outline() {
    if (
      mode?.kind !== "room" ||
      mode.points.length < 3 ||
      outlineArea(mode.points) <= Number.EPSILON
    ) {
      return;
    }
    const room = drawing.rooms.find((r) => r.id === mode.id);
    if (room) {
      change({ ...drawing, rooms: replaceItem(drawing.rooms, { ...room, outline: mode.points }) });
    }
    setMode(undefined);
  }
  function reset() {
    setDraft(undefined);
    select({ kind: "overview" });
    save.reset();
    setDiscard(false);
  }
  const conflictFields = new Set(
    conflict
      ? mergePlan(
          draft.original,
          draft.drawing,
          data.drawing,
          new Map(),
          new Set(data.links.map((link) => link.positionId)),
        ).conflicts.map((c) => c.key)
      : [],
  );
  function fieldState(field: string): FieldState {
    const prefix =
      selection.kind === "overview" ? "page:" + page : selection.kind + ":" + selection.id;
    const key = prefix + ":" + field;
    if (conflictFields.has(key) || conflictFields.has(prefix)) {
      return "conflict";
    }
    return draft?.fields.has(key) ? "changed" : undefined;
  }
  // Während der Eingabe behält die Markierung ihren Ausgangsstand. Zuordnungen
  // und andere Schreibaktionen müssen zuerst wieder auf den aktuellen Stand wechseln.
  const actions = {
    drawing,
    selection,
    select: requestSelection,
    change,
    editable: editable && !mode,
    fieldState,
    links: data.links,
  };
  const error =
    problemOf(save.error)?.message ?? "Speichern fehlgeschlagen. Der Entwurf ist noch hier.";
  const saving = save.isPending || form?.saving === true;
  const pending =
    dirty || !!form?.dirty || saving || (mode?.kind === "room" && mode.points.length > 0);
  const modeLabel =
    mode?.kind === "room"
      ? "Eckpunkte auf dem Plan wählen · " + mode.points.length + " gesetzt"
      : mode?.kind === "move"
        ? "Neuen Ort im Plan wählen"
        : "Ort im Plan wählen";

  return (
    <section className="plan-editor" aria-label="Prinzipschema">
      <title>{data.fileName + " · InfraLink"}</title>
      <div className="plan-bar">
        <div className="plan-title">
          <Link
            className="il-btn il-btn-ghost"
            to="/m/$tenantId/projekte/$projectId/plaene"
            params={{ tenantId, projectId }}
          >
            ‹ Pläne
          </Link>
          <h2 title={data.fileName}>{data.fileName}</h2>
          <Tag>Stand {baseVersion}</Tag>
          {draft ? <Tag>{itemCount(draft.fields.size, "Änderung", "Änderungen")}</Tag> : null}
        </div>
        <div className="plan-actions">
          {!data.canEdit ? (
            <Tag>Nur lesen</Tag>
          ) : (
            <DraftStatus dirty={dirty} saving={save.isPending} />
          )}
          {dirty ? (
            <Button onClick={() => setDiscard(true)} disabled={saving}>
              {conflict ? "Aktuellen Stand laden" : "Verwerfen"}
            </Button>
          ) : null}
          {data.canReadHistory ? (
            <Button onClick={() => setShowHistory(true)}>Verlauf</Button>
          ) : null}
          <Button disabled={dirty || !!mode} onClick={() => setExporting(true)}>
            Exportieren
          </Button>
          {data.canEdit ? (
            <Button
              variant="primary"
              disabled={!draft || saving || !!mode || !!validation}
              onClick={() => {
                if (conflict) {
                  setComparing(true);
                } else if (draft) {
                  save.mutate(draft);
                }
              }}
            >
              Alle speichern
            </Button>
          ) : null}
        </div>
      </div>
      {conflict || save.isError || validation ? (
        <div className="plan-message" role="alert">
          {conflict
            ? "Konflikt · Stand " +
              data.version +
              " wurde inzwischen gespeichert. «Alle speichern» öffnet den Vergleich."
            : (validation ?? error)}
        </div>
      ) : null}
      <div className="plan-work" inert={saving}>
        <PlanNavigator {...actions} changes={draft?.changes} addRoom={addRoom} addZone={addZone} />
        <section id="plan-board" className="plan-board" tabIndex={-1} aria-label="Zeichnung">
          <div className="plan-tools">
            {drawing.pages.length > 1 ? (
              <select
                className="il-select"
                aria-label="Planseite"
                value={page}
                onChange={(e) => {
                  requestSelection({ kind: "overview" }, Number(e.target.value));
                }}
              >
                {drawing.pages.map((_, i) => (
                  <option key={i} value={i + 1}>
                    Seite {i + 1} / {drawing.pages.length}
                  </option>
                ))}
              </select>
            ) : (
              <span>Seite 1 / 1</span>
            )}
            <div className="plan-filter" role="group" aria-label="Vergrösserung">
              <Button
                size="sm"
                variant="ghost"
                aria-label="Verkleinern"
                disabled={zoom <= 1}
                onClick={() => setZoom(zoom - 0.5)}
              >
                −
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={zoom * 100 + " % · Auf Breite einpassen"}
                title="Auf Breite einpassen"
                onClick={() => setZoom(1)}
              >
                {zoom * 100} %
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Vergrössern"
                disabled={zoom >= 5}
                onClick={() => setZoom(zoom + 0.5)}
              >
                +
              </Button>
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={!marks}
              disabled={!!mode}
              onClick={() => setMarks(!marks)}
            >
              Original
            </Button>
            {editable ? (
              <Button
                size="sm"
                icon="plus"
                disabled={!!mode}
                onClick={() => {
                  setMarks(true);
                  begin({ kind: "position" });
                }}
              >
                Position
              </Button>
            ) : null}
          </div>
          {mode ? (
            <div className="plan-message plan-actions">
              <span role="status">{modeLabel} · Klick oder Pfeiltasten und Eingabetaste</span>
              {mode.kind === "room" ? (
                <>
                  <Button
                    size="sm"
                    disabled={!mode.points.length}
                    onClick={() => setMode({ ...mode, points: mode.points.slice(0, -1) })}
                  >
                    Punkt zurück
                  </Button>
                  {mode.points.length >= 3 && outlineArea(mode.points) <= Number.EPSILON ? (
                    <span role="alert">Eckpunkte müssen eine Fläche bilden.</span>
                  ) : null}
                  {mode.points.length >= PLAN_LIMITS.outline ? (
                    <span role="alert">Maximal {PLAN_LIMITS.outline} Eckpunkte.</span>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={mode.points.length < 3 || outlineArea(mode.points) <= Number.EPSILON}
                    onClick={outline}
                  >
                    Fläche abschliessen
                  </Button>
                </>
              ) : null}
              <Button size="sm" onClick={() => requestSelection(selection)}>
                Abbrechen
              </Button>
            </div>
          ) : null}
          <PlanSheet
            key={page}
            pdf={pdf}
            page={page}
            {...actions}
            zoom={zoom}
            marks={marks}
            mode={mode}
            move={move}
            click={mark}
          />
          <div className="plan-foot">
            <span>
              {itemCount(drawing.positions.length, "Position", "Positionen")} ·{" "}
              {itemCount(drawing.rooms.length, "Raum", "Räume")} ·{" "}
              {itemCount(drawing.zones.length, "Zone", "Zonen")}
            </span>
            <span className="plan-key">
              {marks
                ? "Kreis · Position / Quadrat · Raum / Farbe · Regelzone"
                : "Original ohne Markierungen"}
            </span>
            <Button className="plan-jump" size="sm" onClick={() => focusRegion("plan-detail")}>
              {selection.kind === "overview" ? "Zur Bilanz" : "Eigenschaften"} ↓
            </Button>
          </div>
        </section>
        <PlanProperties
          {...actions}
          page={page}
          dirty={dirty}
          redraw={(room) => {
            setMarks(true);
            begin({ kind: "room", id: room.id, points: [] });
          }}
          relocate={(p) => {
            setMarks(true);
            begin({ kind: "move", id: p.id });
          }}
          confirm={(position) => setAssignment({ position, version: baseVersion })}
          unlink={(position, reference, name) =>
            setRemoval({ position, reference, name, version: baseVersion })
          }
        />
      </div>
      <UnsavedChangesGuard dirty={pending} formSaving={saving} onDiscard={reset} />
      {leaveOutline ? (
        <Dialog
          open
          title="Unfertigen Umriss verwerfen?"
          onRequestClose={() => setLeaveOutline(undefined)}
          footer={
            <>
              <Button variant="primary" onClick={() => setLeaveOutline(undefined)}>
                Weiterzeichnen
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  select(leaveOutline.next);
                  if (leaveOutline.targetPage !== undefined) {
                    setPage(leaveOutline.targetPage);
                  }
                  setLeaveOutline(undefined);
                }}
              >
                Eckpunkte verwerfen
              </Button>
            </>
          }
        >
          <p>
            Die bisher gesetzten Eckpunkte gehen beim Verlassen verloren. Der bisherige Raum bleibt
            erhalten.
          </p>
        </Dialog>
      ) : null}
      <Dialog
        open={discard}
        title="Lokalen Entwurf verwerfen?"
        onClose={() => setDiscard(false)}
        footer={
          <>
            <Button onClick={() => setDiscard(false)}>Abbrechen</Button>
            <Button variant="danger" onClick={reset}>
              Entwurf verwerfen
            </Button>
          </>
        }
      >
        <p>
          Ihre ungespeicherten Änderungen gehen verloren. Danach sehen Sie Stand {data.version}.
        </p>
      </Dialog>
      {assignment ? (
        <PlanAssignment
          scope={scope}
          {...assignment}
          onClose={() => setAssignment(undefined)}
          onStateChange={setForm}
          stale={assignment.version !== data.version || !data.canEdit}
        />
      ) : null}
      {removal ? (
        <PlanUnlink
          scope={scope}
          {...removal}
          onClose={() => setRemoval(undefined)}
          onStateChange={setForm}
          stale={removal.version !== data.version || !data.canEdit}
        />
      ) : null}
      {comparing && draft && conflict ? (
        <ResolvePlan
          key={data.version}
          original={draft.original}
          mine={draft.drawing}
          current={data}
          resolve={resolve}
          close={() => setComparing(false)}
        />
      ) : null}
      {showHistory && data.canReadHistory ? (
        <PlanHistory scope={scope} close={() => setShowHistory(false)} />
      ) : null}
      {exporting ? (
        <PlanOutput scope={scope} plan={data} pdf={pdf} onClose={() => setExporting(false)} />
      ) : null}
    </section>
  );
}
