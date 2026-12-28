import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import type { ObjectQuery } from "../../api/device-queries.ts";
import { objectPageQuery } from "../../api/device-queries.ts";
import type { ObjectColumn, ObjectRow } from "../../design-system/index.ts";
import { Button, EmptyState, ObjectTable } from "../../design-system/index.ts";
import { ObjectFlagHelp } from "./ObjectFlagHelp.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { addressOf } from "./device-draft.ts";

const PAGE_SIZE = 200;
const numberFormat = new Intl.NumberFormat("de-CH");
const count = (value: number) => numberFormat.format(value);

function bulkLabel(loading: boolean, selected: boolean, total: number) {
  if (loading) {
    return "Alle bearbeiten …";
  }
  if (selected) {
    return "Auswahl bearbeiten …";
  }
  return total === 1 ? "Treffer bearbeiten …" : `Alle ${count(total)} bearbeiten …`;
}

export type ObjectTarget = {
  readonly deviceId: string;
  readonly objectId: string;
  readonly restored?: boolean;
};
export type BulkSelection = {
  readonly entries: ReadonlyMap<string, number>;
  readonly offset: number;
  readonly limit: number;
  readonly clear: () => void;
};
type Props = {
  readonly columns?: ReadonlyArray<ObjectColumn> | undefined;
  readonly focusFrom?: HTMLInputElement | undefined;
  readonly hidden: boolean;
  readonly onOpen: (target: ObjectTarget) => void;
  readonly tenantId: string;
  readonly controllerId: string;
  readonly filter: Omit<ObjectQuery, "offset" | "limit">;
  /** Massenbearbeitung für die Auswahl oder alle Treffer (FA-514); nur mit Recht. */
  readonly onBulk: ((total: number, selection?: BulkSelection) => void) | undefined;
};

/**
 * Flache Objektliste mit Filtern, seitenweise vom Server (FA-552, FA-553, NFA-102). Auch bei 20'000 Objekten lädt
 * jede Seite nur 200 Zeilen.
 */
export function ObjectList({
  columns,
  tenantId,
  controllerId,
  filter,
  onBulk,
  hidden,
  onOpen,
  focusFrom,
}: Props) {
  const origin = useRef<{
    button: HTMLButtonElement;
    main: HTMLElement | null;
    top: number;
    filterKey: string;
  } | null>(null);
  const filterKey = JSON.stringify([tenantId, controllerId, filter]);
  const region = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const saved = origin.current;
    if (!hidden && saved) {
      origin.current = null;
      if (saved.filterKey !== filterKey || (focusFrom && document.activeElement === focusFrom)) {
        return;
      }
      if (saved.main) {
        saved.main.scrollTop = saved.top;
      }
      if (saved.button.isConnected && !saved.button.disabled) {
        saved.button.focus({ preventScroll: true });
      } else {
        region.current?.focus();
      }
    }
  }, [hidden, filterKey, focusFrom]);
  const [page, setPage] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) {
      scroller.current.scrollTop = 0;
    }
  }, [filterKey, page]);
  const [selection, setSelection] = useState<{
    entries: ReadonlyMap<string, number>;
    anchor: string;
  }>();
  const clear = () => setSelection(undefined);
  const changePage = (next: number) => {
    clear();
    setPage(next);
  };
  const [seenFilter, setSeenFilter] = useState(filterKey);
  // Neuer Filter: zurück auf die erste Seite (React «adjusting state»).
  if (seenFilter !== filterKey) {
    setSeenFilter(filterKey);
    changePage(0);
  }
  const objects = useQuery(
    objectPageQuery(tenantId, controllerId, {
      ...filter,
      offset: page * PAGE_SIZE,
      limit: PAGE_SIZE,
    }),
  );
  // Enter in der Suche wartet auf die neue Seite. Nach Tab bleibt der Fokus beim Benutzer.
  useLayoutEffect(() => {
    if (
      !focusFrom ||
      hidden ||
      objects.isPending ||
      objects.isPlaceholderData ||
      document.activeElement !== focusFrom
    ) {
      return;
    }
    const results = region.current;
    (results?.querySelector<HTMLButtonElement>(".app-object-link:enabled") ?? results)?.focus();
  }, [focusFrom, hidden, objects.isPending, objects.isPlaceholderData]);
  const wrap = (content: React.ReactNode) => (
    <div
      className="app-results"
      hidden={hidden}
      tabIndex={-1}
      ref={region}
      role="region"
      aria-label="Suchergebnisse"
    >
      {content}
    </div>
  );
  if (objects.isError) {
    return wrap(<LoadError error={objects.error} onRetry={() => void objects.refetch()} />);
  }
  const data = objects.data;
  if (data === undefined || (objects.isPlaceholderData && data.total === 0)) {
    return wrap(<EmptyState title="Objekte werden geladen …" />);
  }
  const pages = Math.ceil(data.total / PAGE_SIZE);
  // Nach Bearbeitung oder Live-Update kann die letzte Seite entfallen.
  if (!objects.isPlaceholderData && page > Math.max(0, pages - 1)) {
    changePage(Math.max(0, pages - 1));
  }
  if (data.total === 0) {
    return wrap(<EmptyState title="Keine Objekte" text="Kein Objekt passt zum Filter." />);
  }
  const byId = new Map(data.rows.map((object) => [object.id, object]));
  const rows: Array<ObjectRow> = data.rows.map((object) => ({
    id: object.id,
    type: object.type,
    address: addressOf(object),
    name: object.objectName,
    description: object.description,
    stateText: object.stateText ?? undefined,
    nc: object.notificationClass ?? undefined,
    hw: object.hwPoints,
    alarm: object.alarmDefinition !== null,
    role: object.responsibility,
    deviation: object.origin === "custom" || object.overrides.length > 0,
  }));
  const selected = selection?.entries;
  const stale =
    selected && [...selected].some(([id, version]) => byId.get(id)?.version !== version);
  const toggle = (id: string, checked: boolean, range: boolean) => {
    const entries = new Map(selected);
    const end = data.rows.findIndex((row) => row.id === id);
    const anchor = range ? data.rows.findIndex((row) => row.id === selection?.anchor) : -1;
    const start = anchor < 0 ? end : anchor;
    for (const row of data.rows.slice(Math.min(start, end), Math.max(start, end) + 1)) {
      if (checked) {
        entries.set(row.id, row.version);
      } else {
        entries.delete(row.id);
      }
    }
    setSelection(entries.size ? { entries, anchor: id } : undefined);
  };
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(data.total, (page + 1) * PAGE_SIZE);
  return wrap(
    <>
      <div className="app-list-toolbar">
        <span className="il-td-meta" aria-live="polite">
          {objects.isPlaceholderData
            ? "Objekte werden geladen …"
            : data.total === 1
              ? "1 Objekt"
              : `${count(first)}–${count(last)} von ${count(data.total)} Objekten`}
        </span>
        {onBulk === undefined ? null : (
          <>
            {selected ? (
              <>
                <span role="status">
                  {count(selected.size)} von {count(data.total)} ausgewählt
                </span>
                <Button size="sm" onClick={clear}>
                  Auswahl löschen
                </Button>
              </>
            ) : null}
            <Button
              size="sm"
              disabled={objects.isPlaceholderData || stale}
              onClick={() =>
                onBulk(
                  data.total,
                  selected
                    ? { entries: selected, offset: page * PAGE_SIZE, limit: PAGE_SIZE, clear }
                    : undefined,
                )
              }
            >
              {bulkLabel(objects.isPlaceholderData, Boolean(selected), data.total)}
            </Button>
          </>
        )}
      </div>
      {onBulk ? (
        <span className="il-td-meta">
          Bereich mit Umschalt + Klick oder Umschalt + Leertaste markieren. Filter- und
          Seitenwechsel leeren die Auswahl.
        </span>
      ) : null}
      {stale ? (
        <span role="alert">
          Ausgewählte Objekte haben sich geändert. Auswahl löschen und erneut markieren.
        </span>
      ) : null}
      <div
        ref={scroller}
        className="app-table-scroll app-object-scroll"
        inert={objects.isPlaceholderData}
        aria-hidden={objects.isPlaceholderData || undefined}
        tabIndex={0}
        role="region"
        aria-label="Gefilterte Objekte"
      >
        <ObjectTable
          rows={rows}
          renderFlags={(row, flags) => {
            const object = row.id === undefined ? undefined : byId.get(row.id);
            return object && !objects.isPlaceholderData ? (
              <ObjectFlagHelp object={object} tenantId={tenantId} controllerId={controllerId}>
                {flags}
              </ObjectFlagHelp>
            ) : undefined;
          }}
          columns={columns}
          renderActions={(row) => {
            const object = row.id === undefined ? undefined : byId.get(row.id);
            if (!object) {
              return undefined;
            }
            return (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Öffnen ${row.name}`}
                  className="app-object-link"
                  disabled={objects.isPlaceholderData}
                  onClick={(event) => {
                    const button = event.currentTarget;
                    const main = button.closest<HTMLElement>(".app-main");
                    origin.current = { button, main, filterKey, top: main?.scrollTop ?? 0 };
                    onOpen({ deviceId: object.fieldDeviceId, objectId: object.id });
                  }}
                >
                  Öffnen
                </Button>{" "}
                {onBulk ? (
                  <input
                    type="checkbox"
                    className="app-object-select"
                    aria-label={`Auswählen ${row.name}`}
                    disabled={objects.isPlaceholderData || stale}
                    checked={selected?.has(object.id) ?? false}
                    onChange={(event) =>
                      toggle(
                        object.id,
                        event.currentTarget.checked,
                        "shiftKey" in event.nativeEvent && event.nativeEvent.shiftKey === true,
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.shiftKey && event.key === " ") {
                        event.preventDefault();
                        if (!event.repeat) {
                          toggle(object.id, !event.currentTarget.checked, true);
                        }
                      }
                    }}
                  />
                ) : null}
              </>
            );
          }}
        />
      </div>
      {pages <= 1 ? null : (
        <nav className="app-pager" aria-label="Seiten">
          <Button
            size="sm"
            disabled={objects.isPlaceholderData || page === 0}
            onClick={() => changePage(page - 1)}
          >
            Zurück
          </Button>
          <span className="il-td-meta">
            {objects.isPlaceholderData
              ? `Seite ${count(page + 1)} wird geladen …`
              : `Seite ${count(page + 1)} von ${count(pages)}`}
          </span>
          <Button
            size="sm"
            disabled={objects.isPlaceholderData || page + 1 >= pages}
            onClick={() => changePage(page + 1)}
          >
            Weiter
          </Button>
        </nav>
      )}
    </>,
  );
}
