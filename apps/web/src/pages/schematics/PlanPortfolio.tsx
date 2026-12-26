import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { SITE_PAGE_SIZE, HW_POINTS, planNumber } from "@infralink/domain";
import { planKey, deviceSitesQuery, portfolioQuery } from "../../api/plan-queries.ts";
import type { PlanSite, ProjectScope } from "../../api/plan-queries.ts";
import { Button, Chip, Dialog, Tag } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { itemCount } from "./plan-edit.ts";
import { revisionState } from "./plan-review.ts";

const route = getRouteApi("/m/$tenantId/projekte/$projectId/plaene");
type Location = Omit<PlanSite, "projectId" | "projectName" | "status">;
const fmt = new Intl.NumberFormat("de-CH");

function Target({ site, scope }: { site: Location; scope: ProjectScope }) {
  return (
    <Link
      to="/m/$tenantId/projekte/$projectId/plaene/$planId"
      params={{ ...scope, planId: site.planId }}
      search={{ position: site.positionId }}
    >
      {[
        site.number,
        site.title,
        "Rev. " + site.index,
        "Seite " + site.page,
        "Pos. " + planNumber(site.ordinal - 1),
      ]
        .filter(Boolean)
        .join(" · ")}
    </Link>
  );
}

function DeviceSites({ tenantId, deviceId }: { tenantId: string; deviceId: string }) {
  const list = useQuery(deviceSitesQuery(tenantId, deviceId));
  const [limit, setLimit] = useState(25);
  if (list.isError) {
    return <LoadError error={list.error} onRetry={() => void list.refetch()} />;
  }
  if (!list.data) {
    return <p role="status">Fundstellen werden geladen …</p>;
  }
  return (
    <div className="app-form">
      <p>
        {list.data.length
          ? itemCount(list.data.length, "bestätigte Fundstelle", "bestätigte Fundstellen")
          : "Keine bestätigten Fundstellen in Ihren Projekten."}
      </p>
      {list.data.slice(0, limit).map((s) => (
        <div key={s.planId + "/" + s.positionId}>
          <strong>{s.projectName}</strong> <Tag>{revisionState[s.status]}</Tag>
          <p>
            <Target scope={{ tenantId, projectId: s.projectId }} site={s} />
          </p>
          <p>
            {s.label} · <span className="il-mono">{s.bmk || "Ohne Plan-BMK"}</span>
          </p>
        </div>
      ))}
      {list.data.length > limit ? (
        <Button onClick={() => setLimit(limit + 25)}>Weitere anzeigen</Button>
      ) : null}
    </div>
  );
}

export function DeviceSiteButton({
  tenantId,
  deviceId,
  name,
}: {
  tenantId: string;
  deviceId: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Planfundstellen anzeigen
      </Button>
      {open ? (
        <Dialog
          open
          footer={
            <Button variant="primary" onClick={() => setOpen(false)}>
              Fertig
            </Button>
          }
          title={"Planfundstellen · " + name}
          onRequestClose={() => setOpen(false)}
        >
          <DeviceSites tenantId={tenantId} deviceId={deviceId} />
        </Dialog>
      ) : null}
    </>
  );
}
export function PlanPortfolio({ scope }: { scope: ProjectScope }) {
  const { offset = 0, filter } = route.useSearch();
  const navigate = route.useNavigate();
  const issues = filter === "conflicts";
  function show(selected: boolean, start: number) {
    void navigate({
      search:
        start > 0
          ? { filter: selected ? "conflicts" : "all", offset: start }
          : { filter: selected ? "conflicts" : "all" },
      replace: true,
      resetScroll: false,
    });
  }
  const result = useQuery({
    ...portfolioQuery(scope, offset, issues),
    placeholderData: (previous, query) =>
      query && planKey(scope).every((k, i) => query.queryKey[i] === k) ? previous : undefined,
  });
  if (result.isError) {
    return <LoadError error={result.error} onRetry={() => void result.refetch()} />;
  }
  const data = result.data;
  if (!data) {
    return <p role="status">Projektbilanz wird geladen …</p>;
  }
  return (
    <section className="plan-section plan-portfolio" aria-label="Projektbilanz">
      <div className="plan-headline">
        <h3>Aktuelle Pläne · Projektbilanz</h3>
        <Tag>{itemCount(data.plans, "Plan", "Pläne")}</Tag>
      </div>
      <div className="plan-actions">
        <strong>{itemCount(data.devices, "Feldgerät")}</strong> ·{" "}
        {itemCount(data.objects, "BACnet-Objekt")} ·{" "}
        {itemCount(data.positions, "Position", "Positionen")} · {fmt.format(data.unconfirmed)} ohne
        bestätigtes Gerät
      </div>
      <div className="plan-actions">
        {HW_POINTS.map((k) => (
          <Tag key={k}>
            {k} {fmt.format(data.confirmed[k])}
          </Tag>
        ))}
        <span>Je Feldgerät einmal gezählt</span>
      </div>
      {data.total || issues || offset ? (
        <details open={filter !== undefined || offset > 0 || undefined} className="rev-changes">
          <summary>Fundstellen · {itemCount(data.issues, "Klärfall", "Klärfälle")}</summary>
          <div className="plan-actions">
            <Chip
              active={!issues}
              onClick={() => {
                show(false, 0);
              }}
            >
              Alle
            </Chip>
            <Chip
              active={issues}
              onClick={() => {
                show(true, 0);
              }}
            >
              Widersprüche
            </Chip>
          </div>
          {issues && !data.total ? <p>Keine widersprüchlichen Angaben.</p> : null}
          <ul className="plan-sites" aria-busy={result.isFetching} inert={result.isPlaceholderData}>
            {data.occurrences.map((o) => (
              <li key={o.planId + "/" + o.positionId}>
                <strong className="il-mono">{o.deviceName}</strong>
                <Target scope={scope} site={o} />
                <span>
                  <span className="il-mono">{o.bmk || "Ohne Plan-BMK"}</span> ·{" "}
                  {[o.label, o.signal, o.communication].filter(Boolean).join(" · ")}
                </span>
                {o.conflicts.length ? (
                  <span className="plan-message">Prüfen · {o.conflicts.join(", ")}</span>
                ) : null}
              </li>
            ))}
          </ul>
          {data.total > SITE_PAGE_SIZE || offset > 0 ? (
            <div className="plan-actions">
              <Button
                disabled={!offset}
                onClick={() => show(issues, Math.max(0, offset - SITE_PAGE_SIZE))}
              >
                Zurück
              </Button>
              <span>
                {offset + 1} bis {Math.min(data.total, offset + SITE_PAGE_SIZE)} von {data.total}
              </span>
              <Button
                disabled={offset + SITE_PAGE_SIZE >= data.total}
                onClick={() => show(issues, offset + SITE_PAGE_SIZE)}
              >
                Weiter
              </Button>
            </div>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
