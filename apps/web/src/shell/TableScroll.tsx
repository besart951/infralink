import type { ReactNode } from "react";

/**
 * Breite Tabellen scrollen in sich statt die Seite zu verbreitern (WCAG 1.4.10 erlaubt das für Datentabellen).
 * Der Bereich ist benannt und per Tastatur fokussierbar, damit er sich auch ohne Maus scrollen lässt.
 */
export function TableScroll({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="app-table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
