import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { outdatedQuery, replacementsQuery } from "../../api/catalog-queries.ts";
import { EmptyState, Tag } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";

const LIST_LIMIT = 500;

const FIELD_LABEL: ReadonlyMap<string, string> = new Map([
  ["textFix", "Text-Fix"],
  ["stateText", "Zustandstext"],
  ["notificationClass", "Meldeklasse"],
  ["alarmDefinition", "Alarm/Definition"],
  ["refObject", "Ref.Obj."],
  ["hwPoints", "HW-Punkte"],
  ["unit", "Einheit"],
  ["remark", "Bemerkung"],
  ["gmsVisible", "GMS sichtbar"],
  ["optional", "optional"],
  ["optionalGroup", "Optionsgruppe"],
  ["responsibility", "Zuständigkeit"],
]);

type Change = {
  readonly kind: "added" | "removed" | "changed";
  readonly address: string;
  readonly fields: ReadonlyArray<string>;
};

/** Unterschied einer Vorlage in einer Zeile, z. B. «+ BI02 · AI01: Einheit». */
export function changeText(change: Change): string {
  switch (change.kind) {
    case "added":
      return `+ ${change.address}`;
    case "removed":
      return `− ${change.address}`;
    case "changed":
      return `${change.address}: ${change.fields.map((field) => FIELD_LABEL.get(field) ?? field).join(", ")}`;
    default:
      return change.kind satisfies never;
  }
}

type Props = { readonly tenantId: string; readonly projectId: string | undefined };

/** Liste «Ersatz nötig» (FA-404, PR-07): Feldgeräte, deren B4-Kombination ausläuft. */
export function Replacements({ tenantId, projectId }: Props) {
  const rows = useQuery(replacementsQuery(tenantId, projectId));
  if (rows.isError) {
    return <LoadError error={rows.error} onRetry={() => void rows.refetch()} />;
  }
  if (rows.data === undefined) {
    return <progress aria-label="Liste wird geladen" />;
  }
  if (rows.data.length === 0) {
    return (
      <EmptyState
        title="Kein Ersatz nötig"
        text="Kein Feldgerät verwendet eine auslaufende B4-Kombination oder eine entfernte Vorlage."
      />
    );
  }
  return (
    <TableScroll label="Ersatz nötig">
      <table className="il-table app-table">
        <caption className="il-panel-label app-caption">
          Ersatz nötig: {rows.data.length} Feldgeräte
          {rows.data.length > LIST_LIMIT ? ` (erste ${LIST_LIMIT} angezeigt)` : ""}
        </caption>
        <thead>
          <tr>
            <th scope="col">Feldgerät</th>
            <th scope="col">Vorlage</th>
            <th scope="col">Grund</th>
            <th scope="col">Schaltschrank</th>
          </tr>
        </thead>
        <tbody>
          {rows.data.slice(0, LIST_LIMIT).map((row) => (
            <tr key={row.fieldDeviceId}>
              <td className="il-mono">{row.deviceName}</td>
              <td className="il-mono">
                {row.templatePattern} v{row.templateVersion}
              </td>
              <td>
                {row.reason === "retiring"
                  ? "Kombination läuft aus"
                  : "Vorlage nicht mehr im Katalog"}
              </td>
              <td>
                <Link
                  to="/m/$tenantId/schraenke/$cabinetId"
                  params={{ tenantId, cabinetId: row.cabinetId }}
                  aria-label={`Schaltschrank von ${row.deviceName} öffnen`}
                >
                  Öffnen
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** Feldgeräte mit älterer Vorlagenversion und ihre Unterschiede (FA-405, T-09); übernommen wird nur bewusst. */
export function OutdatedDevices({ tenantId, projectId }: Props) {
  const rows = useQuery(outdatedQuery(tenantId, projectId));
  if (rows.isError) {
    return <LoadError error={rows.error} onRetry={() => void rows.refetch()} />;
  }
  if (rows.data === undefined) {
    return <progress aria-label="Liste wird geladen" />;
  }
  if (rows.data.length === 0) {
    return (
      <EmptyState
        title="Alles aktuell"
        text="Alle Feldgeräte verwenden die neueste Version ihrer Vorlage."
      />
    );
  }
  return (
    <>
      <p className="app-note">
        {rows.data.length === 1 ? "1 Gerät veraltet." : `${rows.data.length} Geräte veraltet.`} Die
        Unterschiede werden erst übernommen, wenn das Gerät bewusst aktualisiert wird.
      </p>
      <TableScroll label="Veraltete Feldgeräte">
        <table className="il-table app-table">
          <caption className="il-panel-label app-caption">
            Veraltete Feldgeräte
            {rows.data.length > LIST_LIMIT ? ` (erste ${LIST_LIMIT} angezeigt)` : ""}
          </caption>
          <thead>
            <tr>
              <th scope="col">Feldgerät</th>
              <th scope="col">Vorlage</th>
              <th scope="col">Unterschiede</th>
              <th scope="col">Schaltschrank</th>
            </tr>
          </thead>
          <tbody>
            {rows.data.slice(0, LIST_LIMIT).map((row) => (
              <tr key={row.fieldDeviceId}>
                <td className="il-mono">{row.deviceName}</td>
                <td className="il-mono">
                  {row.templatePattern} v{row.templateVersion} → <Tag>v{row.latestVersion}</Tag>
                </td>
                <td>{row.changes.map(changeText).join(" · ") || "nur Bezeichnung"}</td>
                <td>
                  <Link
                    to="/m/$tenantId/schraenke/$cabinetId"
                    params={{ tenantId, cabinetId: row.cabinetId }}
                    aria-label={`Schaltschrank von ${row.deviceName} öffnen`}
                  >
                    Öffnen
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}
