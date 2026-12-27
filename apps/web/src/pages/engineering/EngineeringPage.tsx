import { Link, getRouteApi, useNavigate } from "@tanstack/react-router";
import { AcceptancePanel } from "../acceptance/AcceptancePanel.tsx";
import { InspectionPanel } from "../inspections/InspectionPanel.tsx";
import { EmptyState, PanelHeader, Field } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { useController } from "../controller/use-controller.ts";
import { useQuery } from "@tanstack/react-query";
import { sessionQuery } from "../../api/queries.ts";
import { usePresence } from "../../realtime/RealtimeProvider.tsx";
import { PresenceLine } from "../controller/PresenceLine.tsx";
import { FunctionPanel } from "./FunctionPanel.tsx";
import { HandoverPanel } from "./HandoverPanel.tsx";
import { HardwarePanel } from "./HardwarePanel.tsx";
import "./engineering.css";

const route = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section");
const sections = [
  ["kanaele", "Kanalbelegung"],
  ["funktionen", "Funktionsbeschrieb"],
  ["uebergabe", "SPS-Übergabe"],
  ["pruefung", "Inbetriebnahme"],
  ["abnahme", "Mängel und Abnahme"],
] as const;

export function EngineeringPage() {
  const { tenantId, group, cabinet, controller, section } = route.useParams();
  const { handoverId } = route.useSearch();
  const navigate = useNavigate();
  const resolved = useController(tenantId, group, cabinet, controller);
  const params = { tenantId, group, cabinet, controller };
  const active = sections.find(([link]) => link === section);
  const title = active?.[1] ?? "SPS-Planung";
  const row = resolved.controller;
  const session = useQuery(sessionQuery);
  const entries = usePresence(row?.id, null);
  const name = [group, cabinet, controller].join(" · ");
  return (
    <div className="app-view app-engineering">
      <title>{title + " · " + name + " · InfraLink"}</title>
      <PanelHeader
        title={title + " · " + controller}
        subtitle={group + " " + cabinet + " · " + (row?.description || "SPS-Planung")}
        actions={
          <Link
            className="il-btn"
            to="/m/$tenantId/anlagen/$group/$cabinet/$controller"
            params={params}
          >
            Zur Objektliste
          </Link>
        }
      />
      <PresenceLine userId={session.data?.user.id} entries={entries} devices={[]} />
      {sections.length > 1 ? (
        <div className="app-eng-route">
          <Field
            label="SPS-Bereich"
            value={section}
            options={sections.map(([value, label]) => ({ value, label }))}
            onChange={(e) => {
              void navigate({
                to: "/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section",
                params: { ...params, section: e.target.value },
              });
            }}
          />
          <nav aria-label="SPS-Planung" className="app-eng-actions">
            {sections.map(([value, label]) => (
              <Link
                key={value}
                className="il-btn il-btn-sm"
                aria-current={section === value ? "page" : undefined}
                to="/m/$tenantId/anlagen/$group/$cabinet/$controller/planung/$section"
                params={{ ...params, section: value }}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      ) : null}
      {resolved.state === "error" && !row ? (
        <LoadError error={undefined} onRetry={resolved.retry} />
      ) : resolved.state === "loading" ? (
        <p role="status">SPS wird geladen …</p>
      ) : !row || !active || resolved.mstp ? (
        <EmptyState
          title="SPS-Planung nicht verfügbar"
          text="Öffnen Sie den Controller über die Objektliste."
        />
      ) : (
        <div key={row.id + section} className="app-eng-work">
          {section === "abnahme" ? (
            <AcceptancePanel scope={{ tenantId, controllerId: row.id }} />
          ) : null}
          {section === "pruefung" ? (
            <InspectionPanel initial={handoverId} scope={{ tenantId, controllerId: row.id }} />
          ) : null}
          {section === "uebergabe" ? (
            <HandoverPanel scope={{ tenantId, controllerId: row.id }} />
          ) : null}
          {section === "funktionen" ? (
            <FunctionPanel scope={{ tenantId, controllerId: row.id }} />
          ) : null}
          {section === "kanaele" ? (
            <HardwarePanel scope={{ tenantId, controllerId: row.id }} controller={controller} />
          ) : null}
        </div>
      )}
    </div>
  );
}
