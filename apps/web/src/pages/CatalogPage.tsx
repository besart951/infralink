import { canManageCatalog, canRequestB4 } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import {
  b4RequestsQuery,
  currentCatalogQuery,
  outdatedQuery,
  replacementsQuery,
} from "../api/catalog-queries.ts";
import { projectsQuery } from "../api/structure-queries.ts";
import { useMember } from "../api/use-member.ts";
import { Chip, Field, PanelHeader } from "../design-system/index.ts";
import { B4Requests } from "./catalog/B4Requests.tsx";
import { CatalogImport } from "./catalog/CatalogImport.tsx";
import { CatalogVersions } from "./catalog/CatalogVersions.tsx";
import { OutdatedDevices, Replacements } from "./catalog/CatalogUsage.tsx";

const tenantRoute = getRouteApi("/m/$tenantId");

const SECTIONS = ["versions", "import", "requests", "replacements", "outdated"] as const;
type Section = (typeof SECTIONS)[number];

function sectionLabel(section: Section): string {
  switch (section) {
    case "versions":
      return "Versionen";
    case "import":
      return "Import Mastervorlage";
    case "requests":
      return "B4-Anträge";
    case "replacements":
      return "Ersatz nötig";
    case "outdated":
      return "Veraltete Geräte";
    default:
      return section satisfies never;
  }
}

/**
 * Katalogverwaltung (Pflichtenheft 4.4, 6.3): Versionen, Import der B5-Mastervorlage, B4-Anträge sowie die Listen
 * «Ersatz nötig» und «veraltet». Bearbeiten nur Bauherr/MTE; die Oberfläche blendet nur aus, der Server prüft.
 */
export function CatalogPage() {
  const { tenantId } = tenantRoute.useParams();
  const member = useMember(tenantId);
  const manage = member !== undefined && canManageCatalog(member);
  const request = member !== undefined && canRequestB4(member);
  const [section, setSection] = useState<Section>("versions");
  const current = useQuery(currentCatalogQuery(tenantId));
  const requests = useQuery(b4RequestsQuery(tenantId));
  const projects = useQuery(projectsQuery(tenantId));
  const [projectId, setProjectId] = useState<string>();
  const replacements = useQuery(replacementsQuery(tenantId, projectId));
  const outdated = useQuery(outdatedQuery(tenantId, projectId));
  const visible = SECTIONS.filter((entry) => entry !== "import" || manage);

  function count(entry: Section): number | undefined {
    switch (entry) {
      case "requests":
        return requests.data?.filter((row) => row.status === "open").length;
      case "replacements":
        return replacements.data?.length;
      case "outdated":
        return outdated.data?.length;
      case "versions":
      case "import":
        return undefined;
      default:
        return entry satisfies never;
    }
  }

  return (
    <div className="app-view">
      <title>Kataloge · InfraLink</title>
      <PanelHeader
        title={<span id="catalog-title">Katalogverwaltung</span>}
        subtitle={
          current.data === undefined
            ? undefined
            : current.data === null
              ? "Noch keine Version veröffentlicht"
              : `Aktuell: ${current.data.version.label} (Version ${current.data.version.number})`
        }
      />
      <div className="app-chip-row app-chip-row-page" role="group" aria-label="Bereich">
        {visible.map((entry) => {
          const n = count(entry);
          return (
            <Chip key={entry} active={section === entry} onClick={() => setSection(entry)}>
              {sectionLabel(entry)}
              {n === undefined || n === 0 ? "" : ` (${n})`}
            </Chip>
          );
        })}
      </div>
      {section === "versions" ? <CatalogVersions tenantId={tenantId} manage={manage} /> : null}
      {section === "import" && manage ? <CatalogImport tenantId={tenantId} /> : null}
      {section === "requests" ? (
        <B4Requests tenantId={tenantId} manage={manage} request={request} />
      ) : null}
      {section === "replacements" || section === "outdated" ? (
        <div className="app-form app-form-inline">
          <Field
            label="Projekt"
            value={projectId ?? ""}
            options={[
              { value: "", label: "Alle sichtbaren Schaltschränke" },
              ...(projects.data ?? []).map((project) => ({
                value: project.id,
                label: project.name,
              })),
            ]}
            onChange={(event) =>
              setProjectId(event.target.value === "" ? undefined : event.target.value)
            }
          />
        </div>
      ) : null}
      {section === "replacements" ? (
        <Replacements tenantId={tenantId} projectId={projectId} />
      ) : null}
      {section === "outdated" ? (
        <OutdatedDevices tenantId={tenantId} projectId={projectId} />
      ) : null}
    </div>
  );
}
