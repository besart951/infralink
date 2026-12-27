import { useState } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { AcceptanceView } from "../../api/acceptance-queries.ts";
import { acceptanceQuery } from "../../api/acceptance-queries.ts";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, EmptyState, Field, SearchInput } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { DefectList } from "./DefectList.tsx";
import { CriteriaView } from "./CriteriaView.tsx";
import { DecisionDialog } from "./DecisionDialog.tsx";
import { caseCount } from "./acceptance-display.ts";
import type { Edit } from "./acceptance-display.ts";
import "./acceptance.css";

const route = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section");
export function AcceptancePanel({ scope }: { scope: ControllerScope }) {
  const { term = "", cases = "all", offset = 0 } = route.useSearch();
  const query = useQuery({
    ...acceptanceQuery(scope, { q: term, filter: cases, offset }),
    placeholderData: keepPreviousData,
  });
  const status = problemOf(query.error)?.status;
  if (query.isError && status === 403) {
    return (
      <EmptyState
        title="Mängel geschützt"
        text="Für die Abnahmehistorie ist Bearbeitungszugriff erforderlich."
      />
    );
  }
  const view = query.data;
  if (query.isError && (!view || status === 401 || status === 404)) {
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!view) {
    return <p role="status">Mängel und Kriterien werden geprüft …</p>;
  }
  return (
    <Board
      key={JSON.stringify([scope.tenantId, scope.controllerId, view.projectId, view.owner])}
      scope={scope}
      view={view}
      unavailable={query.isError || query.isPaused}
      fetching={query.isFetching}
      placeholder={query.isPlaceholderData}
      retry={() => void query.refetch()}
    />
  );
}
function Board({
  scope,
  view,
  unavailable,
  fetching,
  placeholder,
  retry,
}: {
  scope: ControllerScope;
  view: AcceptanceView;
  unavailable: boolean;
  fetching: boolean;
  placeholder: boolean;
  retry: () => void;
}) {
  const params = route.useParams();
  const { term = "", cases = "all", offset = 0 } = route.useSearch();
  const navigate = route.useNavigate();
  const [edit, open] = useState<{ selection: Edit; token: string }>();
  const [message, tell] = useState("");
  function show(selection: Edit) {
    tell("");
    open({ selection, token: view.token });
  }
  const browse = (q: string, filter: string, after = 0) => {
    tell("");
    void navigate({
      search: { term: q, cases: filter, offset: after },
      replace: true,
      resetScroll: false,
    });
  };
  const filtered = !!term || cases !== "all" || offset > 0;
  return (
    <section className="app-accept app-eng-stack" aria-label="Mängel und Abnahme">
      <div className="app-eng-heading app-accept-status" data-blocked={view.blocked > 0}>
        <div>
          <strong>
            {view.accepted
              ? "Abgenommen · Restarbeiten"
              : !view.owner
                ? "Mängel im aktuellen Projekt"
                : !view.required
                  ? "B5-Abnahme"
                  : view.blocked > 0
                    ? "Abnahme gesperrt"
                    : "Keine technische Sperre"}
          </strong>
          <p>{caseCount(view)}</p>
        </div>
        <div className="app-eng-actions">
          {!view.previewId && view.projectId ? (
            <Link
              className="il-btn"
              to="/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section"
              params={{ ...params, section: "uebergabe" }}
            >
              SPS-Übergabe öffnen
            </Link>
          ) : null}
          {view.canReport && view.previewId ? (
            <Button icon="plus" onClick={() => show({ action: "report" })}>
              Mangel melden
            </Button>
          ) : null}
        </div>
      </div>
      {view.blocked && !view.projectId ? (
        <p>Für die Freigabe der Prüfkriterien braucht die SPS eine aktive Projektzuordnung.</p>
      ) : null}
      <CriteriaView view={view} approve={() => show({ action: "approve" })} />
      {unavailable ? (
        <p role="alert">
          Aktualisierung fehlgeschlagen. <Button onClick={retry}>Erneut laden</Button>
        </p>
      ) : null}
      <div role="status">{message}</div>
      <div className="app-eng-heading">
        <strong>Mängel und Restarbeiten</strong>
        <div className="app-eng-actions app-accept-filters">
          <SearchInput
            label="Mängel suchen"
            value={term}
            onChange={(event) => browse(event.target.value, cases)}
            maxLength={160}
            placeholder="Gerät, Befund, Konto …"
          />
          <Field
            label="Fälle"
            value={cases}
            onChange={(event) => browse(term, event.target.value)}
            options={[
              { value: "all", label: "Alle" },
              { value: "open", label: "Offen" },
              { value: "blocked", label: "Mit Sperre" },
              { value: "late", label: "Überfällig" },
              { value: "resolved", label: "Erledigt" },
            ]}
          />
          {filtered ? <Button onClick={() => browse("", "all")}>Zurücksetzen</Button> : null}
        </div>
      </div>
      <div aria-busy={fetching} inert={placeholder}>
        <DefectList view={view} edit={show} />
      </div>
      {view.total > 30 || offset > 0 ? (
        <div className="app-eng-actions">
          <Button disabled={!offset} onClick={() => browse(term, cases, Math.max(0, offset - 30))}>
            Zurück
          </Button>
          <span>
            {Math.min(view.total, offset + 1)}–{Math.min(view.total, offset + 30)} von {view.total}
          </span>
          <Button
            disabled={offset + 30 >= view.total}
            onClick={() => browse(term, cases, offset + 30)}
          >
            Weiter
          </Button>
        </div>
      ) : null}
      {edit ? (
        <DecisionDialog
          scope={scope}
          initial={edit}
          view={view}
          unavailable={unavailable}
          close={() => open(undefined)}
          done={(text) => {
            open(undefined);
            tell(text);
          }}
        />
      ) : null}
    </section>
  );
}
