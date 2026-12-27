import { caseCount } from "./acceptance-display.ts";
import "./acceptance.css";
import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { AcceptanceView } from "../../api/acceptance-queries.ts";
import { Button, Toggle } from "../../design-system/index.ts";

/** FA-822 · Die ausdrückliche Bestätigung gehört genau zur angezeigten Vorschau. */
export function AcceptanceCheck({
  query,
  link,
  confirmed,
  confirm,
}: {
  query: UseQueryResult<AcceptanceView>;
  link: ReactNode;
  confirmed: string;
  confirm: (token: string) => void;
}) {
  if (query.isError || query.isPaused) {
    return (
      <p role="alert">
        Abnahme konnte nicht geprüft werden.{" "}
        <Button onClick={() => void query.refetch()}>Erneut laden</Button>
      </p>
    );
  }
  const view = query.data;
  if (!view) {
    return <p role="status">Prüfkriterien und Mängel werden geprüft …</p>;
  }
  if (!view.owner) {
    return <p role="alert">Nur die Bauherrschaft kann die Abnahme bestätigen.</p>;
  }
  if (!view.required) {
    return <p>Abnahme der B5-Revision ohne technisches Prüfprotokoll.</p>;
  }
  const source = view.sources.find((s) => s.id === view.criteria?.sourceId);
  return (
    <section aria-label="Technische Abnahme" className="app-accept-check">
      <strong>{view.blocked ? "Abnahme gesperrt" : "Prüfkriterien erfüllt"}</strong>
      {view.criteria && source ? (
        <p>
          {view.criteria.reference} · {source.name} · v{source.version}
        </p>
      ) : null}
      {view.blocks.length ? (
        <ul>
          {view.blocks.map((reason, index) => (
            <li key={index}>{reason}</li>
          ))}
        </ul>
      ) : null}
      <p>{caseCount(view)}</p>
      {link}
      {view.blocked === 0 ? (
        <label className="app-accept-toggle">
          <Toggle
            label="Stand geprüft"
            checked={confirmed === view.token}
            onChange={(event) => confirm(event.target.checked ? view.token : "")}
          />
          Stand geprüft, offene Restarbeiten bleiben bestehen.
        </label>
      ) : null}
    </section>
  );
}
