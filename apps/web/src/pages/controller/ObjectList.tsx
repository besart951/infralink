import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import type { ObjectQuery } from "../../api/device-queries.ts";
import { objectPageQuery } from "../../api/device-queries.ts";
import type { ObjectRow } from "../../design-system/index.ts";
import { Button, EmptyState, ObjectTable } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { addressOf } from "./device-draft.ts";

const PAGE_SIZE = 200;

export type ObjectTarget = {
  readonly deviceId: string;
  readonly objectId: string;
  readonly restored?: boolean;
};
type Props = {
  readonly focusFrom?: HTMLInputElement | undefined;
  readonly hidden: boolean;
  readonly onOpen: (target: ObjectTarget) => void;
  readonly tenantId: string;
  readonly controllerId: string;
  readonly filter: Omit<ObjectQuery, "offset" | "limit">;
  /** Massenbearbeitung für alle gefilterten Objekte (FA-514); nur mit Recht. */
  readonly onBulk: ((total: number) => void) | undefined;
};

/**
 * Flache Objektliste mit Filtern, seitenweise vom Server (FA-552, FA-553, NFA-102). Auch bei 20'000 Objekten lädt
 * jede Seite nur 200 Zeilen.
 */
export function ObjectList({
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
  const filterKey = JSON.stringify([controllerId, filter]);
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
  const [seenFilter, setSeenFilter] = useState(filterKey);
  // Neuer Filter: zurück auf die erste Seite (React «adjusting state»).
  if (seenFilter !== filterKey) {
    setSeenFilter(filterKey);
    setPage(0);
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
  if (data === undefined) {
    return wrap(<EmptyState title="Objekte werden geladen …" />);
  }
  const pages = Math.ceil(data.total / PAGE_SIZE);
  // Nach Bearbeitung oder Live-Update kann die letzte Seite entfallen.
  if (!objects.isPlaceholderData && page > Math.max(0, pages - 1)) {
    setPage(Math.max(0, pages - 1));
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
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(data.total, (page + 1) * PAGE_SIZE);
  return wrap(
    <>
      <div className="app-list-toolbar">
        <span className="il-td-meta" aria-live="polite">
          {data.total === 1 ? "1 Objekt" : `${first}–${last} von ${data.total} Objekten`}
        </span>
        {onBulk === undefined ? null : (
          <Button size="sm" disabled={objects.isPlaceholderData} onClick={() => onBulk(data.total)}>
            Alle {data.total} bearbeiten …
          </Button>
        )}
      </div>
      <div className="app-table-scroll" tabIndex={0} role="region" aria-label="Gefilterte Objekte">
        <ObjectTable
          rows={rows}
          renderEdit={(row, column) => {
            if (column !== "description") {
              return undefined;
            }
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
                {row.description}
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
            onClick={() => setPage(page - 1)}
          >
            Zurück
          </Button>
          <span className="il-td-meta">
            Seite {page + 1} von {pages}
          </span>
          <Button
            size="sm"
            disabled={objects.isPlaceholderData || page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            Weiter
          </Button>
        </nav>
      )}
    </>,
  );
}
