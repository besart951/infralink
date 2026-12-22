import { useState } from "react";
import { Button } from "../design-system/index.ts";

/** Die Auswahl gilt für die ganze Tabelle, der Browser zeichnet nur eine Seite. */
export function useTablePage<T>(rows: ReadonlyArray<T>, label: string, limit = 50) {
  const [index, setIndex] = useState(0);
  const pages = Math.ceil(rows.length / limit);
  const page = Math.min(index, Math.max(pages - 1, 0));
  const start = page * limit;
  const navigation =
    pages <= 1 ? null : (
      <nav className="app-pager" aria-label={label}>
        <Button size="sm" disabled={page === 0} onClick={() => setIndex(page - 1)}>
          Zurück
        </Button>
        <span role="status">
          {start + 1}–{Math.min(start + limit, rows.length)} von {rows.length}
        </span>
        <Button size="sm" disabled={page + 1 >= pages} onClick={() => setIndex(page + 1)}>
          Weiter
        </Button>
      </nav>
    );
  return { reset: () => setIndex(0), items: rows.slice(start, start + limit), navigation };
}
