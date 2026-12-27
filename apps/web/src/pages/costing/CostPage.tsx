import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { costingQuery, costKey } from "../../api/cost-queries.ts";
import type { CommercialScope } from "../../api/cost-queries.ts";
import { useMember } from "../../api/use-member.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Chip, PanelHeader, Tag } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { BookPanel } from "./BookPanel.tsx";
import { Estimates } from "./Estimates.tsx";
import { Offers } from "./Offers.tsx";
import type { WorkArea } from "./cost-shared.tsx";
import "../engineering/engineering.css";
import "./costing.css";
const route = getRouteApi("/m/$tenantId/projekte/$projectId/kalkulation");
export function CostPage() {
  const { tenantId, projectId } = route.useParams();
  const member = useMember(tenantId);
  const title = member?.companyType === "owner" ? "Offerten" : "Kalkulation";
  return (
    <div className="app-view app-engineering">
      <title>{title + " · InfraLink"}</title>
      <PanelHeader
        title={title}
        actions={
          <Link className="il-btn" to="/m/$tenantId/projekte" params={{ tenantId }}>
            Projekte
          </Link>
        }
      />
      <div className="app-eng-work app-cost">
        {member ? (
          <Work
            scope={{ tenantId, projectId, userId: member.userId, companyId: member.companyId }}
            key={[tenantId, projectId, member.userId, member.companyId].join("/")}
          />
        ) : (
          <p role="status">Zugriff wird geprüft …</p>
        )}
      </div>
    </div>
  );
}
const tabs = [
  ["estimates", "Kalkulationen"],
  ["books", "Preislisten"],
  ["offers", "Offerten"],
] as const;
type Tab = (typeof tabs)[number][0];
function Work({ scope }: { scope: CommercialScope }) {
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const view = useQuery(costingQuery(scope));
  const [tab, select] = useState<Tab>("estimates"),
    [editing, lock] = useState(false);
  const [notice, tell] = useState(""),
    [released, open] = useState("");
  const refresh = () => client.invalidateQueries({ queryKey: costKey(scope) });
  const data = view.data;
  if (view.isError && (!data || [401, 403, 404].includes(problemOf(view.error)?.status ?? 0))) {
    return <LoadError error={view.error} onRetry={() => void view.refetch()} />;
  }
  if (!data) {
    return <p role="status">Projekt wird geladen …</p>;
  }
  if (data.firm && data.firm.id !== scope.companyId) {
    return <p role="alert">Firma gewechselt. Projekt neu öffnen.</p>;
  }
  const current = data.firm ? tab : "offers";
  const change = (next: Tab) => {
    select(next);
    tell("");
  };
  const area: WorkArea = {
    data,
    scope,
    refresh,
    verify: () => verifyDraftSession(client, session.data),
    edit: (active) => {
      lock(active);
      tell("");
    },
    tell,
  };
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>{data.project.name}</strong>
          {data.firm ? (
            <>
              <Tag>Firmenintern</Tag>
              <span>{data.firm.name}</span>
              {!data.canWrite ? <Tag>Nur lesen</Tag> : null}
            </>
          ) : (
            <Tag>Für den Bauherrn freigegeben</Tag>
          )}
        </div>
        {data.firm ? (
          <div className="app-eng-actions" role="group" aria-label="Kalkulationsbereich">
            {tabs.map(([value, label]) => (
              <Chip
                key={value}
                active={value === current}
                disabled={editing && value !== current}
                onClick={() => change(value)}
              >
                {label}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {view.isError ? <LoadError error={view.error} onRetry={() => void view.refetch()} /> : null}
      {current === "estimates" ? (
        <Estimates
          area={area}
          prices={() => change("books")}
          released={(id) => {
            open(id);
            lock(false);
            select("offers");
            tell("Offerte freigegeben. Der Bauherr kann diese Fassung jetzt öffnen.");
          }}
        />
      ) : null}
      {current === "books" ? <BookPanel area={area} /> : null}
      {current === "offers" ? <Offers area={area} selected={released} choose={open} /> : null}
    </>
  );
}
