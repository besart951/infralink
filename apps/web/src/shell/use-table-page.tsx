import { useRef, useState } from "react";
import { Button } from "../design-system/index.ts";

/** Seitenwechsel für vom Server geladene und lokal aufgeteilte Tabellen. */
export function usePageRange(total: number, label: string, limit: number) {
  const [index, setIndex] = useState(0);
  const range = useRef<HTMLSpanElement>(null);
  const pages = Math.ceil(total / limit);
  const page = Math.min(index, Math.max(pages - 1, 0));
  // Eine Bestätigung oder ein Live-Update kann die letzte Seite entfernen.
  if (index !== page) {
    setIndex(page);
  }
  const offset = page * limit;
  const end = Math.min(offset + limit, total);
  function move(next: number) {
    // Am Seitenrand wird die auslösende Schaltfläche deaktiviert.
    range.current?.focus({ preventScroll: true });
    setIndex(next);
  }
  const navigation =
    pages <= 1 ? null : (
      <nav className="app-pager" aria-label={label}>
        <Button size="sm" disabled={page === 0} onClick={() => move(page - 1)}>
          Zurück
        </Button>
        <span ref={range} tabIndex={-1} role="status" className="il-td-meta">
          {(offset + 1).toLocaleString("de-CH")}
          {end > offset + 1 ? "–" + end.toLocaleString("de-CH") : null}
          {" von "}
          {total.toLocaleString("de-CH")}
        </span>
        <Button size="sm" disabled={page + 1 >= pages} onClick={() => move(page + 1)}>
          Weiter
        </Button>
      </nav>
    );
  return { offset, navigation, reset: () => setIndex(0) };
}

/** Die Auswahl gilt für die ganze Tabelle, der Browser zeichnet nur eine Seite. */
export function useTablePage<T>(rows: ReadonlyArray<T>, label: string, limit = 50) {
  const page = usePageRange(rows.length, label, limit);
  return { ...page, items: rows.slice(page.offset, page.offset + limit) };
}
