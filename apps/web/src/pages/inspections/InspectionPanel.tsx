import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { sourcesQuery } from "../../api/inspection-queries.ts";
import type { InspectionView } from "../../api/inspection-queries.ts";
import { EmptyState, Field } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { problemOf } from "../../api/problem.ts";
import { ProtocolView } from "./ProtocolView.tsx";
import "./inspection.css";

type Source = InspectionView["source"];
function sourceTitle(entry: Source) {
  return (
    "v" +
    entry.version +
    " · " +
    entry.name +
    " · " +
    entry.projectName +
    (entry.revisionNumber === null ? "" : " · SPS-Revision " + entry.revisionNumber)
  );
}
export function InspectionPanel({
  scope,
  initial,
}: {
  scope: ControllerScope;
  initial: string | undefined;
}) {
  const query = useQuery(sourcesQuery(scope));
  if (query.isError && problemOf(query.error)?.status === 403) {
    return (
      <EmptyState
        title="Prüfprotokolle geschützt"
        text="Für den Prüfverlauf ist ein Bearbeitungszugriff im Projekt erforderlich."
      />
    );
  }
  if (query.isError && (!query.data || [401, 404].includes(problemOf(query.error)?.status ?? 0))) {
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) {
    return <p role="status">Übergaben werden geladen …</p>;
  }
  const [first] = query.data.history;
  if (!first) {
    return (
      <EmptyState
        title="Noch keine Prüfgrundlage"
        text={
          query.data.canPrepare
            ? "Öffnen Sie die SPS-Übergabe und halten Sie dort den zu prüfenden Stand fest."
            : "Eine gespeicherte SPS-Übergabe ist für die Prüfung erforderlich."
        }
      />
    );
  }
  return <Chooser scope={scope} initial={initial ?? first.id} history={query.data.history} />;
}
function Chooser({
  scope,
  initial,
  history,
}: {
  scope: ControllerScope;
  initial: string;
  history: Array<Source>;
}) {
  const [id, select] = useState(initial);
  const [version, setVersion] = useState<number>();
  const current = history.find((h) => h.id === id) ?? history[0];
  if (!current) {
    return null;
  }
  return (
    <section aria-label="Inbetriebnahme" className="app-inspect">
      <ProtocolView
        key={current.id + "/" + (version ?? "work")}
        scope={{ ...scope, handoverId: current.id }}
        version={version}
        choose={setVersion}
        sources={
          <Field
            label="SPS-Übergabe"
            value={current.id}
            options={history.map((h) => ({ value: h.id, label: sourceTitle(h) }))}
            onChange={(e) => {
              select(e.target.value);
              setVersion(undefined);
            }}
          />
        }
      />
    </section>
  );
}
