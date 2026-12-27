import type { Result } from "@infralink/domain";
import {
  controllerGaDevice,
  err,
  ok,
  isLocked,
  isOneOf,
  RESPONSIBILITIES,
} from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import type { DeviceDetailDto, DeviceSummaryDto } from "../api/device-queries.ts";
import { deviceDetailQuery, deviceListQuery, objectPageQuery } from "../api/device-queries.ts";
import { problemOf } from "../api/problem.ts";
import { reviewKey, reviewStateQuery } from "../api/review-queries.ts";
import { sessionQuery, verifyDraftSession } from "../api/queries.ts";
import { structureKey } from "../api/structure-queries.ts";
import {
  BACNET_TYPES,
  Breadcrumb,
  Button,
  Chip,
  DraftStatus,
  EmptyState,
  Field,
  MetaBar,
  PanelHeader,
  SearchInput,
  TypeRail,
} from "../design-system/index.ts";
import { UnsavedChangesGuard } from "../drafts/UnsavedChangesGuard.tsx";
import { useListDraft } from "../drafts/use-list-draft.ts";
import { LoadError } from "../feedback/LoadError.tsx";
import { useNotify } from "../feedback/toaster.tsx";
import { expectOk } from "./catalog/shared.ts";
import type { FormState } from "../drafts/DraftFormDialog.tsx";
import { ControllerDialog } from "./controller/ControllerDialog.tsx";
import { CreateDeviceDialog } from "./controller/CreateDeviceDialog.tsx";
import type { DraftField } from "./controller/device-draft.ts";
import { deviceOfKey, missingDraftTarget, parseNc, saveBodyOf } from "./controller/device-draft.ts";
import type { BulkChange, CustomObject, SpecificationKey } from "./controller/DeviceDialogs.tsx";
import {
  BulkDialog,
  CustomObjectDialog,
  DeleteDeviceDialog,
  SpecificationDialog,
} from "./controller/DeviceDialogs.tsx";
import type { DeviceActions } from "./controller/DeviceList.tsx";
import type { DeviceIssue } from "./controller/device-issue.ts";
import { hasCellFinding, saveIssue } from "./controller/device-issue.ts";
import { DeviceList } from "./controller/DeviceList.tsx";
import type { BulkSelection, ObjectTarget } from "./controller/ObjectList.tsx";
import { ObjectViews } from "./controller/ObjectViews.tsx";
import { viewKey } from "./controller/object-views.ts";
import type { ObjectView } from "./controller/object-views.ts";
import { parseControllerSearch } from "./controller/controller-search.ts";
import { ObjectList } from "./controller/ObjectList.tsx";
import { useController } from "./controller/use-controller.ts";
import { PresenceLine } from "./controller/PresenceLine.tsx";
import { ReviewBar } from "./controller/ReviewBar.tsx";
import type { ReviewTarget } from "./controller/ReviewFindings.tsx";
import { ReviewPanel } from "./controller/ReviewPanel.tsx";
import { usePresence } from "../realtime/RealtimeProvider.tsx";

const controllerRoute = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller");
const URL_DELAY_MS = 250;
const BULK_PAGE = 500;

const NC_FORMAT_ERROR = "Meldeklasse leer lassen oder 0–255 eingeben (PR-14).";

type Overlay =
  | { readonly kind: "create" }
  | { readonly kind: "delete"; readonly device: DeviceSummaryDto }
  | { readonly kind: "loadingSpec" }
  | { readonly kind: "spec"; readonly detail: DeviceDetailDto }
  | {
      readonly kind: "bulk";
      readonly selection: BulkSelection | undefined;
      readonly snapshot: Promise<Result<ReadonlyMap<string, number>, "changed">>;
      readonly total: number;
      readonly filterKey: string;
    }
  | { readonly kind: "custom"; readonly detail: DeviceDetailDto };

function focusReturn(button: HTMLElement | null) {
  button?.focus();
}
function failureText(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/**
 * Hauptspalte eines Controllers: Feldgeräte mit aufklappbaren Objekten, Zähler, Filter und Entwurf mit «Alle
 * speichern» (Pflichtenheft 4.5, 4.6, FA-552 bis FA-554). Pfad und Filter stehen in der URL (#32); mit Filter
 * zeigt die Ansicht die flache, seitenweise Objektliste (NFA-102).
 */
export function ControllerView() {
  // Auch bei leerem Entwurf kann ein lokaler Wiederholungsschritt existieren.
  const { tenantId, group, cabinet, controller } = controllerRoute.useParams();
  return <ControllerWorkspace key={JSON.stringify([tenantId, group, cabinet, controller])} />;
}
function ControllerWorkspace() {
  const { tenantId, group, cabinet, controller: gaDevice } = controllerRoute.useParams();
  const search = controllerRoute.useSearch();
  const navigate = useNavigate({ from: "/m/$tenantId/anlagen/$group/$cabinet/$controller" });
  const queryClient = useQueryClient();
  const notify = useNotify();
  const beforeSettle = useRef<Element | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  // Beim Speichern kann der letzte offene Entwurf aus der gefilterten Liste fallen.
  useLayoutEffect(() => {
    const field = beforeSettle.current;
    beforeSettle.current = null;
    if (field && !field.isConnected && document.activeElement === document.body) {
      saveButton.current?.focus();
    }
  });
  const [focusFrom, setFocusFrom] = useState<HTMLInputElement>();
  const [text, setText] = useState(search.q ?? "");
  const [seenQuery, setSeenQuery] = useState(search.q);
  const [searchTarget, setTarget] = useState<ObjectTarget>();
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget>();
  const target = reviewTarget ?? searchTarget;
  const back = () => {
    if (reviewTarget) {
      if (searchTarget) {
        setTarget({ ...searchTarget, restored: true });
      }
      setReviewTarget(undefined);
    } else {
      setTarget(undefined);
    }
  };
  const [formState, setFormState] = useState<FormState>();
  const [headerOpen, setHeaderOpen] = useState(false);
  const [discardRequested, setDiscardRequested] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>();
  const draft = useListDraft<DraftField>({ history: true });
  const dismissDraftError = useRef<(() => void) | undefined>(undefined);
  const showDraftError = useCallback(
    (message: string) => {
      dismissDraftError.current?.();
      dismissDraftError.current = notify(message, "bad");
    },
    [notify],
  );
  // FA-554: Vor der nächsten Ansage den Hinweis zum vorherigen Entwurf entfernen.
  // Die eigentlichen Befunde bleiben an ihren Feldern bis zur Korrektur erhalten.
  useLayoutEffect(
    () => () => {
      dismissDraftError.current?.();
      dismissDraftError.current = undefined;
    },
    [draft.changes],
  );
  // FA-708: Die Geräteversion gehört zum jeweiligen Entwurfsstand, auch nach Wiederholen.
  const bases = new Map(
    [...draft.changes].map(([key, row]) => [deviceOfKey(key), row.baseVersion]),
  );
  const dirtyDevices = new Set(bases.keys());
  const [issues, setIssues] = useState<ReadonlyMap<string, DeviceIssue>>(new Map());
  const failedSaveCount = useRef(0);
  // Eine Ansage nach dem Rendern, nur für Befunde, die zum aktuellen Entwurf passen.
  useLayoutEffect(() => {
    const count = failedSaveCount.current;
    if (!count) {
      return;
    }
    failedSaveCount.current = 0;
    const first = saveButton.current
      ?.closest(".app-view")
      ?.querySelector<HTMLElement>(".app-cell-error");
    const reason = first?.textContent || "Eingaben prüfen und erneut speichern.";
    showDraftError(
      count + (count === 1 ? " Feldgerät" : " Feldgeräte") + " nicht gespeichert. " + reason,
    );
  }, [issues, showDraftError]);
  const [conflicts, setConflicts] = useState<ReadonlyMap<string, number>>(new Map());
  const conflictTotal = [...conflicts.values()].reduce((sum, count) => sum + count, 0);
  const session = useQuery({ ...sessionQuery, refetchOnWindowFocus: "always" });
  const [activeDevice, setActiveDevice] = useState<string | null>(null);
  const userId = session.data?.user.id;
  const resolved = useController(tenantId, group, cabinet, gaDevice);
  const controllerId = resolved.controller?.id;
  const presence = usePresence(controllerId, activeDevice);
  const mstpDeviceId = resolved.mstp?.id ?? "direct";
  const withBus = (resolved.controller?.mstpDevices.length ?? 0) > 0;
  const sheetLabel = resolved.mstp
    ? "MS/TP " + gaDevice
    : resolved.controller
      ? "Controller " + gaDevice
      : "GA-Gerät " + gaDevice;
  const list = useQuery({
    ...deviceListQuery(tenantId, controllerId ?? "", mstpDeviceId),
    enabled: controllerId !== undefined,
  });
  const review = useQuery({
    ...reviewStateQuery(tenantId, controllerId ?? ""),
    enabled: controllerId !== undefined,
  });
  const [reviewOpen, setReviewOpen] = useState(false);
  // Ein Prüfbericht gilt der ganzen SPS. Bei einem Sprung ins Busgerät bleibt
  // dessen Entwurf auch nach der Rückkehr sichtbar und unter derselben Sperre.
  const reviewList = useQuery({
    ...deviceListQuery(tenantId, controllerId ?? ""),
    enabled:
      controllerId !== undefined &&
      withBus &&
      !resolved.mstp &&
      (reviewOpen || dirtyDevices.size > 0),
  });

  // Neue URL von aussen (Zurück, Link): Suchfeld während des Renderns nachführen (React «adjusting state»).
  if (search.q !== seenQuery) {
    setSeenQuery(search.q);
    if ((search.q ?? "") !== text) {
      setText(search.q ?? "");
    }
  }

  useEffect(() => {
    if (reviewTarget || text === (search.q ?? "")) {
      return;
    }
    const timer = setTimeout(() => {
      void navigate({
        search: (previous) => ({ ...previous, q: text === "" ? undefined : text }),
        replace: true,
      });
    }, URL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, search.q, navigate, reviewTarget]);

  const invalidate = async () => {
    const updates = [queryClient.invalidateQueries({ queryKey: structureKey(tenantId) })];
    if (controllerId !== undefined) {
      updates.push(queryClient.invalidateQueries({ queryKey: reviewKey(tenantId, controllerId) }));
    }
    await Promise.all(updates);
  };
  const forget = (deviceId: string) =>
    setIssues((current) => {
      const updated = new Map(current);
      updated.delete(deviceId);
      return updated;
    });
  const detailOf = (deviceId: string) =>
    queryClient.fetchQuery(deviceDetailQuery(tenantId, controllerId ?? "", deviceId));

  const saveAll = useMutation({
    mutationFn: async () => {
      const byDevice = new Map<string, Map<string, ReadonlyMap<DraftField, string>>>();
      const found = new Map<string, DeviceIssue>();
      for (const [key, row] of draft.changes) {
        const deviceId = deviceOfKey(key);
        const nc = row.fields.get("nc");
        if (nc !== undefined && parseNc(nc) === undefined) {
          found.set(deviceId, {
            kind: "error",
            invalidNc: key,
            message: NC_FORMAT_ERROR,
          });
        }
        const entries =
          byDevice.get(deviceId) ?? new Map<string, ReadonlyMap<DraftField, string>>();
        entries.set(key, row.fields);
        byDevice.set(deviceId, entries);
      }
      // Sammelspeichern prüft zuerst alles und sendet nur, wenn alles gültig ist (FA-554).
      const versions = new Map<string, number>();
      if (found.size > 0) {
        return { saved: [], versions, issues: found };
      }
      const saved: Array<string> = [];
      for (const [deviceId, changes] of byDevice) {
        let detail: DeviceDetailDto | undefined;
        try {
          detail = await detailOf(deviceId);
          // Ein Kontowechsel kann auch zwischen zwei Geräten stattfinden.
          await verifyDraftSession(queryClient, session.data);
          if (missingDraftTarget(detail, changes.keys())) {
            found.set(deviceId, { kind: "missing" });
            continue;
          }
          const base = bases.get(deviceId) ?? detail.device.version;
          const written = unwrap(
            await api.PUT("/field-devices/{id}", {
              params: { path: { id: deviceId }, header: tenantHeader(tenantId) },
              body: saveBodyOf(detail, base, changes),
            }),
          );
          saved.push(...changes.keys());
          // Während des PUT können weitere Änderungen im Entwurf bleiben (FA-708).
          versions.set(deviceId, written.version);
        } catch (error: unknown) {
          const problem = problemOf(error);
          if (problem?.status === 401) {
            throw error;
          }
          found.set(deviceId, saveIssue(problem, detail, changes));
        }
      }
      return { saved, versions, issues: found };
    },
    onSuccess: async ({ saved, versions, issues: found }) => {
      const devices = versions.size;
      // Erst den Serverstand laden, dann die im Entwurf verbliebenen Werte vergleichen.
      await invalidate();
      const active = document.activeElement;
      beforeSettle.current = active?.closest(".app-device-body") ? active : null;
      draft.settle(saved);
      if (devices > 0) {
        draft.rebaseRows((key) => versions.get(deviceOfKey(key)));
      }
      failedSaveCount.current = found.size;
      setIssues(found);
      if (devices > 0) {
        notify(`${devices} Feldgerät${devices === 1 ? "" : "e"} gespeichert`, "ok");
      }
    },
    onError: (error) => {
      draft.settle([]);
      if (problemOf(error)?.status !== 401) {
        notify("Speichern fehlgeschlagen. Ihre Änderungen sind noch da.", "bad");
      }
    },
  });

  const discardDevice = (deviceId: string) => {
    for (const key of draft.changes.keys()) {
      if (deviceOfKey(key) === deviceId) {
        draft.discardRow(key);
      }
    }
    draft.clearHistory();
    forget(deviceId);
  };

  const run = async (action: () => Promise<void>, success: string) => {
    try {
      await action();
      await invalidate();
      notify(success, "ok");
    } catch (error: unknown) {
      notify(failureText(error), "bad");
    }
  };

  const onConflicts = useCallback(
    (deviceId: string, count: number) =>
      setConflicts((current) => {
        if ((current.get(deviceId) ?? 0) === count) {
          return current;
        }
        const updated = new Map(current);
        if (count === 0) {
          updated.delete(deviceId);
        } else {
          updated.set(deviceId, count);
        }
        return updated;
      }),
    [],
  );

  const editVersion = (detail: DeviceDetailDto) => {
    const id = detail.device.id;
    const issue = issues.get(id);
    if (issue && (!dirtyDevices.has(id) || (issue.kind === "error" && !hasCellFinding(issue)))) {
      forget(id);
    }
    return bases.get(id) ?? detail.device.version;
  };
  const actions: DeviceActions = {
    onPasteCells: (detail, cells) => {
      const version = editVersion(detail);
      draft.setMany(cells.map((cell) => ({ ...cell, row: { ...cell.row, version } })));
    },
    onConflicts,
    onActive: setActiveDevice,
    onEdit: (detail, key, row, field, value) => {
      draft.set(
        key,
        { ...row, version: editVersion(detail) },
        field,
        value,
        field !== "active" && field !== "gmsVisible",
      );
    },
    onDuplicate: (device) =>
      void run(async () => {
        unwrap(
          await api.POST("/field-devices/{id}/duplicate", {
            params: { path: { id: device.id }, header: tenantHeader(tenantId) },
          }),
        );
      }, `${device.name} dupliziert`),
    onDelete: (device) => setOverlay({ kind: "delete", device }),
    onSpec: (device) => {
      // Nur die letzte Anforderung darf einen Dialog öffnen (FA-554).
      const request = { kind: "loadingSpec" } as const;
      setOverlay(request);
      void detailOf(device.id).then(
        (detail) =>
          setOverlay((current) => (current === request ? { kind: "spec", detail } : current)),
        (error: unknown) => {
          setOverlay((current) => (current === request ? undefined : current));
          notify(failureText(error), "bad");
        },
      );
    },
    onTemplateUpdate: (detail) =>
      void run(async () => {
        unwrap(
          await api.POST("/field-devices/{id}/template-update", {
            params: { path: { id: detail.device.id }, header: tenantHeader(tenantId) },
            body: { version: detail.device.version },
          }),
        );
      }, `${detail.device.name} auf neue Vorlage gesetzt`),
    onAddObject: (detail) => {
      if ([...draft.changes.keys()].some((key) => deviceOfKey(key) === detail.device.id)) {
        notify("Bitte zuerst die Änderungen an diesem Feldgerät speichern oder verwerfen.", "info");
        return;
      }
      setOverlay({ kind: "custom", detail });
    },
    onResolveVersion: (deviceId, version) => {
      draft.rebaseRows((key) => (deviceOfKey(key) === deviceId ? version : undefined));
      forget(deviceId);
    },
    onDiscardDevice: saveAll.isPending ? undefined : discardDevice,
  };

  const selection = {
    type: search.typ,
    q: search.q,
    plantId: search.plantId,
    responsibility: search.responsibility,
    deviation: search.deviation,
    errors: search.errors,
  };
  const filter = { ...selection, mstpDeviceId };
  const filterKey = JSON.stringify([tenantId, controllerId, filter]);
  const pendingText = text !== (search.q ?? "");
  const changeFilter = (patch: typeof search) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  // Alle Treffer beim Öffnen festhalten. Eine gleich grosse Ersatzmenge darf nie mitgeschrieben werden.
  const readBulk = async (
    total: number,
    selection?: BulkSelection,
  ): Promise<Result<ReadonlyMap<string, number>, "changed">> => {
    const entries = new Map<string, number>();
    const limit = selection?.limit ?? BULK_PAGE;
    for (let offset = selection?.offset ?? 0; ; offset += limit) {
      const page = await queryClient.fetchQuery({
        ...objectPageQuery(tenantId, controllerId ?? "", { ...filter, offset, limit }),
        staleTime: 0,
      });
      if (page.total !== total) {
        return err("changed");
      }
      for (const row of page.rows) {
        if (!selection || selection.entries.has(row.id)) {
          entries.set(row.id, row.version);
        }
      }
      if (selection || offset + limit >= total) {
        break;
      }
    }
    return entries.size === (selection?.entries.size ?? total) ? ok(entries) : err("changed");
  };
  const openBulk = (total: number, selection?: BulkSelection) => {
    const snapshot = selection
      ? Promise.resolve(ok(selection.entries))
      : readBulk(total).catch((error: unknown) => {
          notify(failureText(error), "bad");
          return err("changed" as const);
        });
    setOverlay({ kind: "bulk", total, filterKey, selection, snapshot });
  };
  const applyBulk = async (change: BulkChange): Promise<Result<number, "changed">> => {
    if (
      overlay?.kind !== "bulk" ||
      overlay.filterKey !== filterKey ||
      pendingText ||
      draft.changes.size > 0
    ) {
      return err("changed");
    }
    const id = controllerId ?? "";
    const { selection } = overlay;
    const snapshot = await overlay.snapshot;
    const current = await readBulk(overlay.total, selection);
    if (
      !snapshot.ok ||
      !current.ok ||
      [...current.value].some(([key, version]) => snapshot.value.get(key) !== version)
    ) {
      return err("changed");
    }
    const ids = [...current.value.keys()];
    const versions = [...current.value.values()];
    await verifyDraftSession(queryClient, session.data);
    const result = unwrap(
      await api.POST("/controllers/{id}/objects/bulk", {
        params: { path: { id }, header: tenantHeader(tenantId) },
        body: { ids, versions, ...change },
      }),
    );
    draft.clearHistory();
    await invalidate();
    selection?.clear();
    notify(result.updated === 1 ? "1 Objekt geändert" : `${result.updated} Objekte geändert`, "ok");
    return ok(result.updated);
  };

  const data = list.data;
  const reviewDevices = withBus ? reviewList.data?.devices : data?.devices;
  const visibleDevices =
    withBus && !resolved.mstp && reviewDevices && data
      ? [
          ...data.devices,
          ...reviewDevices.filter(
            (device) =>
              device.mstpDeviceId !== null &&
              (device.id === reviewTarget?.deviceId || dirtyDevices.has(device.id)),
          ),
        ]
      : (data?.devices ?? []);
  const storageKey = userId && controllerId ? viewKey(tenantId, userId, controllerId) : undefined;
  const [layout, setLayout] = useState<{ key: string; columns: ObjectView["columns"] }>();
  const columns = layout && layout.key === storageKey ? layout.columns : undefined;
  const applyView = (next: ObjectView | undefined) => {
    setTarget(undefined);
    setFocusFrom(undefined);
    setText(next?.search.q ?? "");
    setLayout(next && storageKey ? { key: storageKey, columns: next.columns } : undefined);
    void navigate({ search: next?.search ?? {}, replace: true });
  };
  const hasFilters = Object.values(selection).some((value) => value !== undefined);
  const filtered = columns !== undefined || hasFilters;
  const plants = new Map(
    resolved.cabinet?.plants
      .filter((plant) => resolved.controller?.plantIds.includes(plant.id))
      .map((plant) => [plant.id, plant.code]),
  );
  const selectedPlant = search.plantId ? plants.get(search.plantId) : undefined;
  // Entwürfe bleiben mit derselben Geräteinstanz und Sperre sichtbar (FA-554, FA-706).
  const [seenFilter, setSeenFilter] = useState(filterKey);
  if (filterKey !== seenFilter) {
    setSeenFilter(filterKey);
    if (overlay?.kind === "bulk") {
      setOverlay(undefined);
    }
    setTarget(undefined);
    setReviewTarget(undefined);
  }
  const formDetail =
    overlay?.kind === "spec" || overlay?.kind === "custom" ? overlay.detail : undefined;
  const formDevice =
    formDetail && visibleDevices.find((device) => device.id === formDetail.device.id);
  const formAccess = {
    holder:
      formDevice?.lockedBy && formDevice.lockedBy.userId !== userId
        ? formDevice.lockedBy
        : undefined,
    blocked:
      formDetail && (!formDevice || formDevice.version > formDetail.device.version)
        ? "Das Feldgerät hat sich geändert. Bitte schliessen und den aktuellen Stand öffnen."
        : formDetail && dirtyDevices.has(formDetail.device.id)
          ? "Bitte zuerst die Änderungen an diesem Feldgerät speichern oder verwerfen."
          : review.data && isLocked(review.data.controller.status)
            ? "Der Controller ist zur Bearbeitung gesperrt."
            : undefined,
  };
  const canCreate = data?.canEdit.includes("structure") === true;
  const counters = data?.counters;
  const canSave = draft.dirtyCount > 0 && !saveAll.isPending;
  const canUndo = draft.canUndo && !saveAll.isPending;
  const canRedo = draft.canRedo && !saveAll.isPending;
  const moveHistory = (direction: "undo" | "redo") => {
    if (!(direction === "undo" ? canUndo : canRedo)) {
      return;
    }
    beforeSettle.current = document.activeElement;
    draft[direction]();
    setIssues(
      (current) =>
        new Map(
          [...current].filter(([, issue]) => issue.kind === "conflict" || hasCellFinding(issue)),
        ),
    );
  };

  if (resolved.state === "restricted" && resolved.cabinet) {
    return (
      <section className="app-view app-controller">
        <title>{gaDevice + " · " + resolved.cabinet.number + " · InfraLink"}</title>
        <EmptyState
          title="Objektliste nicht verfügbar"
          text="Für Objektlisten brauchen Sie Zugang zu einem offenen Projekt dieses Schaltschranks."
          action={
            <Link
              to="/m/$tenantId/schraenke/$cabinetId"
              params={{ tenantId, cabinetId: resolved.cabinet.id }}
            >
              Zum Schaltschrank <span className="il-mono">{resolved.cabinet.number}</span>
            </Link>
          }
        />
      </section>
    );
  }

  return (
    <section
      className="app-view app-controller"
      aria-labelledby="controller-title"
      onBlurCapture={(event) => {
        if (event.target.tagName === "INPUT") {
          draft.endTyping();
        }
      }}
      onKeyDownCapture={(event) => {
        // Die Kurzhilfe hat Vorrang vor dem Objekteditor und dem Rücksprung zur Trefferliste.
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          const hint = event.currentTarget.querySelector<HTMLElement>(
            String.raw`.app-flag-hint:is(:popover-open, .\:popover-open)`,
          );
          if (hint) {
            event.preventDefault();
            event.stopPropagation();
            hint.hidePopover();
          }
        }
      }}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          document.activeElement?.closest("dialog") ||
          event.altKey
        ) {
          return;
        }
        const key = event.key.toLowerCase();
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && (key === "z" || (!event.shiftKey && key === "y"))) {
          // Textfelder, Suche und IME behalten den nativen Eingabeverlauf.
          if (
            document.activeElement?.closest(
              "textarea, input:not([type=checkbox]), select, [role=textbox], [contenteditable]:not([contenteditable=false])",
            )
          ) {
            return;
          }
          event.preventDefault();
          if (!event.repeat) {
            moveHistory(key === "y" || event.shiftKey ? "redo" : "undo");
          }
          return;
        }
        if (event.shiftKey) {
          return;
        }
        if (modifier && key === "s") {
          event.preventDefault();
          if (canSave && !event.repeat) {
            saveButton.current?.click();
          }
        } else if (
          event.key === "Escape" &&
          target &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.repeat &&
          document.activeElement?.closest(".app-device-list")
        ) {
          event.preventDefault();
          back();
        }
      }}
    >
      <PanelHeader
        title={<span id="controller-title">{sheetLabel}</span>}
        subtitle={
          resolved.mstp
            ? resolved.mstp.name || "MS/TP-Gerät"
            : resolved.controller
              ? resolved.controller.description || "Ohne SPS-Beschreibung"
              : undefined
        }
        actions={
          <div className="app-actions app-controller-actions">
            {resolved.controller && !resolved.mstp ? (
              <Link
                className="il-btn il-btn-sm"
                to="/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section"
                params={{ tenantId, group, cabinet, controller: gaDevice, section: "kanaele" }}
              >
                SPS-Planung öffnen
              </Link>
            ) : null}
            {resolved.controller && !resolved.mstp ? (
              <Button size="sm" onClick={() => setHeaderOpen(true)}>
                Kopfdaten
              </Button>
            ) : null}
            {data?.canEdit.length || draft.canUndo || draft.canRedo ? (
              <>
                <Button
                  variant="ghost"
                  aria-disabled={!canUndo}
                  tabIndex={canUndo ? 0 : -1}
                  aria-keyshortcuts="Control+Z Meta+Z"
                  title="Entwurf rückgängig machen (Strg+Z oder ⌘Z ausserhalb von Textfeldern)"
                  onClick={() => moveHistory("undo")}
                >
                  Rückgängig
                </Button>
                <Button
                  variant="ghost"
                  aria-disabled={!canRedo}
                  tabIndex={canRedo ? 0 : -1}
                  aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z"
                  title="Entwurf wiederholen (Strg+Y oder ⇧⌘Z ausserhalb von Textfeldern)"
                  onClick={() => moveHistory("redo")}
                >
                  Wiederholen
                </Button>
              </>
            ) : null}
            {draft.dirtyCount > 0 ? (
              <Button
                variant="ghost"
                disabled={saveAll.isPending}
                onClick={() => setDiscardRequested(true)}
              >
                Verwerfen
              </Button>
            ) : null}
            <Button
              variant="primary"
              ref={saveButton}
              aria-keyshortcuts="Control+S Meta+S"
              title="Alle speichern (Strg+S oder ⌘S)"
              aria-disabled={!canSave}
              tabIndex={canSave ? 0 : -1}
              onClick={() => {
                if (!canSave) {
                  return;
                }
                const invalid = saveButton.current
                  ?.closest(".app-view")
                  ?.querySelector<HTMLInputElement>(".app-device-body input[data-format-error]");
                if (invalid) {
                  if (invalid === document.activeElement) {
                    showDraftError(
                      (invalid.getAttribute("aria-label") ?? "Meldeklasse") +
                        ". " +
                        (invalid.dataset["formatError"] ?? NC_FORMAT_ERROR),
                    );
                  } else {
                    invalid.focus();
                  }
                  // Auch eine bereits fokussierte Meldeklasse kann seitlich ausser Sicht sein.
                  invalid.scrollIntoView?.({ inline: "nearest", block: "nearest" });
                  return;
                }
                // Nichts wird still überschrieben: erst pro Konflikt wählen (FA-708, T-15).
                if (conflictTotal > 0) {
                  showDraftError(
                    `Bitte zuerst bei ${conflictTotal} ${conflictTotal === 1 ? "Konflikt" : "Konflikten"} wählen: «Meins behalten» oder «Neuen übernehmen».`,
                  );
                  document.querySelector<HTMLElement>(".app-conflict button")?.focus();
                  return;
                }
                draft.beginSave();
                saveAll.mutate();
              }}
            >
              Alle speichern
              {draft.dirtyCount > 0 ? ` (${draft.dirtyCount.toLocaleString("de-CH")})` : ""}
            </Button>
            {canCreate ? (
              <Button variant="accent" onClick={() => setOverlay({ kind: "create" })}>
                Feldgerät anlegen
              </Button>
            ) : null}
          </div>
        }
      />
      {data?.canEdit.length || draft.dirtyCount > 0 ? (
        <DraftStatus fields={draft.dirtyCount} saving={saveAll.isPending} />
      ) : null}
      <UnsavedChangesGuard
        allowSamePathNavigation
        dirty={draft.dirtyCount > 0 || formState?.dirty === true || formState?.saving === true}
        controllerDraft={{
          fields: draft.dirtyCount,
          devices: dirtyDevices.size,
          saving: saveAll.isPending || formState?.saving === true,
          formDirty: formState?.dirty === true,
          discardRequested,
          onDismiss: () => setDiscardRequested(false),
        }}
        onDiscard={() => {
          setDiscardRequested(false);
          draft.discard();
          setIssues(new Map());
          saveButton.current?.focus();
        }}
      />
      <title>
        {(controllerId
          ? sheetLabel +
            " · " +
            group +
            " " +
            cabinet +
            (selectedPlant ? " · Anlage " + selectedPlant : "")
          : "Controller") + " · InfraLink"}
      </title>
      <Breadcrumb
        items={[
          { label: group, kind: "code" },
          {
            label: resolved.cabinet ? `${cabinet} ${resolved.cabinet.name}` : cabinet,
            kind: "code",
          },
          { label: gaDevice, kind: "sps" },
          ...(selectedPlant === undefined
            ? []
            : [{ label: "Anlage " + selectedPlant, kind: "current" as const }]),
        ]}
      />
      {withBus && resolved.controller ? (
        <nav className="app-chips app-sheet-links" aria-label="GA-Blätter">
          {[
            {
              gaDevice: controllerGaDevice(resolved.controller.letter),
              name: "SPS · Prüfung und Export",
            },
            ...resolved.controller.mstpDevices,
          ].map((sheet) => (
            <Link
              key={sheet.gaDevice}
              to="/m/$tenantId/anlagen/$group/$cabinet/$controller"
              params={{ tenantId, group, cabinet, controller: sheet.gaDevice }}
              search={selectedPlant ? { plantId: search.plantId } : {}}
              aria-current={sheet.gaDevice === gaDevice ? "page" : undefined}
              title={sheet.name || "MS/TP-Gerät"}
              className="il-chip"
            >
              {sheet.gaDevice}
              {sheet.name ? " · " + sheet.name : ""}
            </Link>
          ))}
        </nav>
      ) : null}
      {headerOpen && resolved.controller ? (
        <ControllerDialog
          tenantId={tenantId}
          target={{ kind: "edit", controller: resolved.controller }}
          onClose={() => setHeaderOpen(false)}
        />
      ) : null}
      {resolved.mstp || controllerId === undefined || review.data === undefined ? null : (
        <ReviewBar
          acceptanceLink={
            <Link
              className="il-btn"
              to="/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section"
              params={{ tenantId, group, cabinet, controller: gaDevice, section: "abnahme" }}
            >
              Mängel und Abnahme öffnen
            </Link>
          }
          gaDevice={gaDevice}
          tenantId={tenantId}
          controllerId={controllerId}
          state={review.data}
          panelOpen={reviewOpen && !reviewTarget}
          panelId="controller-review"
          onTogglePanel={() => (reviewTarget ? back() : setReviewOpen((open) => !open))}
        />
      )}
      {reviewOpen && withBus && reviewList.isError ? (
        <LoadError error={reviewList.error} onRetry={() => void reviewList.refetch()} />
      ) : null}
      {reviewOpen && controllerId !== undefined && review.data !== undefined ? (
        <ReviewPanel
          key={controllerId}
          away={reviewTarget !== undefined}
          onOpen={setReviewTarget}
          id="controller-review"
          tenantId={tenantId}
          controllerId={controllerId}
          state={review.data}
          devices={reviewDevices ?? []}
        />
      ) : null}
      {reviewTarget ? (
        <div className="app-list-toolbar">
          <Button ref={focusReturn} size="sm" onClick={back} aria-keyshortcuts="Escape">
            Zurück zum Prüfbericht
          </Button>
          {reviewDevices && !reviewDevices.some((device) => device.id === reviewTarget.deviceId) ? (
            <span role="status" tabIndex={-1} ref={focusReturn}>
              Feldgerät nicht mehr vorhanden.
            </span>
          ) : null}
        </div>
      ) : null}
      {target ? (
        <span className="il-td-meta">
          Tab zum nächsten Feld · Strg+S oder ⌘S zum Speichern · Esc zurück aus dem Gerät
        </span>
      ) : null}
      <PresenceLine entries={presence} userId={userId} devices={visibleDevices} />
      {reviewTarget || counters === undefined ? null : (
        <>
          <MetaBar
            items={[
              {
                label: withBus
                  ? "Feldgeräte " + gaDevice
                  : filtered
                    ? "Feldgeräte am Controller"
                    : "Feldgeräte",
                value: String(data?.devices.length ?? 0),
              },
              {
                label: withBus
                  ? "Objekte " + gaDevice
                  : filtered
                    ? "Objekte am Controller"
                    : "Objekte",
                value: String(Object.values(counters.types).reduce((sum, count) => sum + count, 0)),
              },
              ...(["DO", "AO", "DI", "AI"] as const).map((point) => ({
                label: point,
                value: String(counters.hw[point]),
              })),
            ]}
          />
          <TypeRail
            counts={counters.types}
            active={search.typ}
            onSelect={(type) =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  typ: previous.typ === type ? undefined : type,
                }),
                replace: true,
              })
            }
          />
        </>
      )}
      {!reviewTarget ? (
        <div className="app-filterbar" role="search">
          <SearchInput
            label="Objekte filtern"
            aria-description="Mit Enter zum ersten Treffer."
            onBlur={() => setFocusFrom(undefined)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.repeat) {
                event.preventDefault();
                setFocusFrom(event.currentTarget);
                if (!pendingText) {
                  setTarget(undefined);
                }
              }
            }}
            placeholder="Object Name oder Description …"
            value={text}
            onChange={(event) => {
              setFocusFrom(undefined);
              setText(event.target.value);
            }}
          />
          <div className="app-chips" role="group" aria-label="Objekttyp">
            {BACNET_TYPES.map((type) => (
              <Chip
                key={type}
                active={search.typ === type}
                onClick={() =>
                  void navigate({
                    search: (previous) => ({
                      ...previous,
                      typ: previous.typ === type ? undefined : type,
                    }),
                    replace: true,
                  })
                }
              >
                {type}
              </Chip>
            ))}
          </div>
          <div className="app-object-filters">
            <Field
              label="Anlage"
              value={search.plantId ?? ""}
              options={[
                { value: "", label: "Alle Anlagen" },
                ...(search.plantId && !plants.has(search.plantId)
                  ? [{ value: search.plantId, label: "Anlage nicht zugeordnet" }]
                  : []),
                ...[...plants]
                  .toSorted((a, b) => a[1] - b[1])
                  .map(([value, code]) => ({ value, label: String(code) })),
              ]}
              onChange={(event) => changeFilter({ plantId: event.target.value || undefined })}
            />
            <Field
              label="Zuständigkeit"
              value={search.responsibility ?? ""}
              options={[
                { value: "", label: "Alle" },
                { value: "P", label: "P · Planer" },
                { value: "U", label: "U · Unternehmer" },
              ]}
              onChange={(event) => {
                const value = event.target.value;
                changeFilter({
                  responsibility: isOneOf(RESPONSIBILITIES, value) ? value : undefined,
                });
              }}
            />
            <div className="app-chips" role="group" aria-label="Weitere Objektfilter">
              <Chip
                active={search.deviation === true}
                onClick={() => changeFilter({ deviation: search.deviation ? undefined : true })}
              >
                Abweichungen
              </Chip>
              <Chip
                active={search.errors === true}
                onClick={() => changeFilter({ errors: search.errors ? undefined : true })}
              >
                Fehler
              </Chip>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={!hasFilters && !text}
              onClick={() => applyView(columns ? { columns, search: {} } : undefined)}
            >
              Filter zurücksetzen
            </Button>
            {storageKey ? (
              <ObjectViews
                plants={plants}
                key={storageKey}
                storageKey={storageKey}
                search={parseControllerSearch({ ...search, q: text })}
                columns={columns}
                onApply={applyView}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {!reviewTarget && search.errors ? (
        <span className="il-td-meta">
          Fehler am Objekt oder Feldgerät, die Speichern oder Einreichen in Phase 3 oder 5
          blockieren.
        </span>
      ) : null}
      {resolved.state === "error" ? (
        <LoadError error={undefined} onRetry={resolved.retry} />
      ) : resolved.state === "missing" ? (
        <EmptyState title="Controller nicht gefunden" text="Der Pfad passt zu keinem Controller." />
      ) : controllerId !== undefined && search.plantId && selectedPlant === undefined ? (
        <EmptyState
          title="Anlage nicht zugeordnet"
          text="Diese Anlage gehört nicht zum gewählten Controller."
          action={
            <Button onClick={() => changeFilter({ plantId: undefined })}>Alle Anlagen</Button>
          }
        />
      ) : list.isError ? (
        <LoadError error={list.error} onRetry={() => void list.refetch()} />
      ) : controllerId === undefined || data === undefined ? (
        <EmptyState title="Wird geladen …" />
      ) : (
        <>
          {filtered ? (
            <>
              {target && !reviewTarget ? (
                <div className="app-list-toolbar">
                  <Button size="sm" onClick={back} aria-keyshortcuts="Escape">
                    Zurück zu den Treffern
                  </Button>
                  {!data.devices.some((device) => device.id === target.deviceId) ? (
                    <span role="status">Feldgerät nicht mehr vorhanden.</span>
                  ) : null}
                </div>
              ) : null}
              {!target && dirtyDevices.size > 0 ? (
                <p>Für Massenänderungen zuerst Entwürfe speichern oder verwerfen.</p>
              ) : null}
              <ObjectList
                columns={columns}
                focusFrom={pendingText ? undefined : focusFrom}
                hidden={target !== undefined}
                onOpen={setTarget}
                tenantId={tenantId}
                controllerId={controllerId}
                filter={filter}
                onBulk={
                  !pendingText &&
                  dirtyDevices.size === 0 &&
                  (data.canEdit.includes("p-object") || data.canEdit.includes("u-object"))
                    ? openBulk
                    : undefined
                }
              />
            </>
          ) : null}
          {filtered && !target && dirtyDevices.size > 0 ? (
            <span className="il-td-meta">Offene Entwürfe</span>
          ) : null}
          {!filtered && visibleDevices.length === 0 ? (
            <EmptyState
              title="Keine Feldgeräte"
              text={
                canCreate
                  ? "Legen Sie das erste Feldgerät aus einer Vorlage an."
                  : "Dieses GA-Gerät hat noch keine Feldgeräte."
              }
              action={
                canCreate ? (
                  <Button variant="accent" onClick={() => setOverlay({ kind: "create" })}>
                    Feldgerät anlegen
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <DeviceList
              saving={saveAll.isPending}
              phaseLocked={review.data !== undefined && isLocked(review.data.controller.status)}
              tenantId={tenantId}
              controllerId={controllerId}
              target={target}
              onBack={back}
              devices={
                filtered || reviewTarget
                  ? visibleDevices.filter(
                      (device) => device.id === target?.deviceId || dirtyDevices.has(device.id),
                    )
                  : visibleDevices
              }
              canEdit={data.canEdit}
              draft={draft}
              issues={new Map([...issues].filter(([id]) => dirtyDevices.has(id)))}
              actions={actions}
              userId={userId}
            />
          )}
        </>
      )}
      {overlay?.kind === "create" && controllerId !== undefined ? (
        <CreateDeviceDialog
          mstp={resolved.mstp}
          initialPlantId={selectedPlant === undefined ? undefined : search.plantId}
          onStateChange={setFormState}
          tenantId={tenantId}
          controllerId={controllerId}
          onClose={() => setOverlay(undefined)}
          onCreated={() => undefined}
          canFillPlaceholders={data?.canEdit.includes("execution-data") === true}
        />
      ) : null}
      {overlay?.kind === "delete" ? (
        <DeleteDeviceDialog
          device={overlay.device}
          onClose={() => setOverlay(undefined)}
          onConfirm={async () => {
            expectOk(
              await api.DELETE("/field-devices/{id}", {
                params: {
                  path: { id: overlay.device.id },
                  header: tenantHeader(tenantId),
                  query: { version: overlay.device.version },
                },
              }),
            );
            discardDevice(overlay.device.id);
            if (searchTarget?.deviceId === overlay.device.id) {
              setTarget(undefined);
            }
            if (reviewTarget?.deviceId === overlay.device.id) {
              setReviewTarget(undefined);
            }
            await invalidate();
            notify(`${overlay.device.name} gelöscht`, "ok");
          }}
        />
      ) : null}
      {overlay?.kind === "spec" ? (
        <SpecificationDialog
          onStateChange={setFormState}
          detail={overlay.detail}
          access={formAccess}
          editable={
            overlay.detail.canEdit.includes("execution-data") &&
            data?.canEdit.includes("execution-data") === true
          }
          onClose={() => setOverlay(undefined)}
          onSave={async (specification: Partial<Record<SpecificationKey, string>>) => {
            await verifyDraftSession(queryClient, session.data);
            const detail = overlay.detail;
            unwrap(
              await api.PUT("/field-devices/{id}", {
                params: { path: { id: detail.device.id }, header: tenantHeader(tenantId) },
                body: { ...saveBodyOf(detail, detail.device.version, new Map()), specification },
              }),
            );
            await invalidate();
            notify("Spezifikation gespeichert", "ok");
          }}
        />
      ) : null}
      {overlay?.kind === "custom" ? (
        <CustomObjectDialog
          access={formAccess}
          onStateChange={setFormState}
          detail={overlay.detail}
          onClose={() => setOverlay(undefined)}
          onSave={async (object: CustomObject) => {
            await verifyDraftSession(queryClient, session.data);
            const detail = overlay.detail;
            const body = saveBodyOf(detail, detail.device.version, new Map());
            unwrap(
              await api.PUT("/field-devices/{id}", {
                params: { path: { id: detail.device.id }, header: tenantHeader(tenantId) },
                body: { ...body, customObjects: [...body.customObjects, object] },
              }),
            );
            await invalidate();
            notify(`${object.type}${String(object.address).padStart(2, "0")} hinzugefügt`, "ok");
          }}
        />
      ) : null}
      {overlay?.kind === "bulk" && overlay.filterKey === filterKey && !pendingText ? (
        <BulkDialog
          total={overlay.total}
          selected={overlay.selection?.entries.size}
          onApply={applyBulk}
          onClose={() => setOverlay(undefined)}
        />
      ) : null}
    </section>
  );
}
