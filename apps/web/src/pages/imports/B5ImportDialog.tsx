import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { catalogKey } from "../../api/catalog-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Chip, Dialog, Field, Flag, MetaBar, Tag } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";

/** Lange Listen im Bericht kürzen; die Zusammenfassung zählt immer alles. */
const LIST_LIMIT = 300;

async function send(tenantId: string, projectId: string, file: File, checksum: string | undefined) {
  const form = new FormData();
  form.append("file", file);
  // Multipart: der Client sendet das FormData unverändert, der Browser setzt die Grenze im Content-Type.
  const common = {
    body: { file: "" },
    bodySerializer: () => form,
  };
  return unwrap(
    checksum === undefined
      ? await api.POST("/projects/{id}/imports/b5/preview", {
          ...common,
          params: { path: { id: projectId }, header: tenantHeader(tenantId) },
        })
      : await api.POST("/projects/{id}/imports/b5", {
          ...common,
          params: {
            path: { id: projectId },
            query: { checksum },
            header: tenantHeader(tenantId),
          },
        }),
  );
}

type Report = Awaited<ReturnType<typeof send>>;
type DeviceStatus = Report["devices"][number]["status"];

const STATUS_LABEL: Record<DeviceStatus, string> = {
  new: "neu",
  same: "gleich",
  different: "abweichend",
  "only-infralink": "nur in InfraLink",
};

const STRUCTURE_LABEL: Record<Report["structure"][number]["kind"], string> = {
  "building-group": "Gebäudegruppe",
  "iws-code": "IWS-Code",
  cabinet: "Schaltschrank",
  plant: "Anlage",
  controller: "Controller",
  mstp: "MS/TP-Gerät",
  room: "Raum/Zone",
};

const FIELD_LABEL: ReadonlyMap<string, string> = new Map([
  ["description", "Description"],
  ["textFix", "Text-Fix"],
  ["textIndividual", "Text-Individuell"],
  ["stateText", "Zustandstext"],
  ["notificationClass", "Meldeklasse"],
  ["alarmDefinition", "Alarm/Definition"],
  ["gmsVisible", "GMS sichtbar"],
  ["refObject", "Ref.Obj."],
  ["hwPoints", "HW-Punkte"],
  ["unit", "Einheit"],
  ["remark", "Bemerkung"],
  ["bmk", "BMK"],
  ["responsibility", "P/U"],
  ["object", "Objekt"],
  ["ipAddress", "IP-Adresse"],
  ["subnetMask", "Subnetz"],
  ["gateway", "Gateway"],
  ["location", "Location"],
  ["deviceInstance", "Device Instance"],
]);

/**
 * B5-Import für ein Projekt (Pflichtenheft 6.2, ADR 0007): Datei wählen, Prüfbericht mit Abgleich ansehen, dann
 * übernehmen. Übernommen wird dieselbe Datei wie in der Vorschau (Prüfsumme); vorhandene Feldgeräte zeigt der
 * Bericht mit ihren Abweichungen und lässt sie unverändert.
 */
export function B5ImportDialog({
  tenantId,
  project,
  onClose,
}: {
  readonly tenantId: string;
  readonly project: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [file, setFile] = useState<File>();
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState<string>();

  const run = useMutation({
    mutationFn: async ({
      selected,
      checksum,
    }: {
      readonly selected: File;
      readonly checksum?: string;
    }) => send(tenantId, project.id, selected, checksum),
    onSuccess: async (result) => {
      setReport(result);
      setError(undefined);
      if (result.applied !== null) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: structureKey(tenantId) }),
          queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) }),
        ]);
        notify(
          `B5 übernommen: ${result.applied.devices} Feldgeräte, ${result.applied.objects} Objekte`,
          "ok",
        );
      }
    },
    onError: (failure) =>
      setError(problemOf(failure)?.message ?? "Keine Verbindung. Bitte erneut versuchen."),
  });

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file !== undefined) {
      run.mutate({ selected: file });
    }
  }

  const applicable =
    report !== undefined && report.applied === null && report.blockers.length === 0;
  return (
    <Dialog
      open
      wide
      title={`B5-Import «${project.name}»`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Schliessen</Button>
          {applicable && file !== undefined ? (
            <Button
              variant="primary"
              disabled={run.isPending}
              onClick={() => run.mutate({ selected: file, checksum: report.checksum })}
            >
              Übernehmen
            </Button>
          ) : null}
        </>
      }
    >
      <form className="app-form" onSubmit={preview}>
        <Field
          label="B5-Datei"
          type="file"
          accept=".xlsx,.xlsm"
          hint="Blätter «Projekt Controller …». Zuerst erscheint der Prüfbericht; übernommen wird erst danach."
          error={error}
          onChange={(event) => {
            const input = event.target;
            setFile("files" in input ? (input.files?.[0] ?? undefined) : undefined);
            setReport(undefined);
            setError(undefined);
          }}
        />
        <div className="app-actions">
          <Button type="submit" disabled={file === undefined || run.isPending}>
            Prüfen
          </Button>
        </div>
        {run.isPending ? <progress aria-label="Datei wird verarbeitet" /> : null}
      </form>
      {report === undefined ? null : <B5Report report={report} />}
    </Dialog>
  );
}

function count<T>(items: ReadonlyArray<T>, test: (item: T) => boolean): number {
  return items.filter(test).length;
}

function B5Report({ report }: { readonly report: Report }) {
  const [filter, setFilter] = useState<DeviceStatus | "all">("all");
  const devices =
    filter === "all" ? report.devices : report.devices.filter((entry) => entry.status === filter);
  const errors = count(report.issues, (issue) => issue.severity === "error");
  const warnings = report.issues.length - errors;
  return (
    <section className="app-report" aria-labelledby="b5-report-title">
      <h3 id="b5-report-title" className="app-section-title">
        {report.applied === null
          ? `Prüfbericht ${report.cabinet} (noch nicht übernommen)`
          : `Übernommen in ${report.cabinet}`}
      </h3>
      <MetaBar
        items={[
          { label: "Katalog", value: report.catalogVersion.label },
          {
            label: "Struktur neu",
            value: String(count(report.structure, (item) => !item.exists)),
          },
          {
            label: "Feldgeräte",
            value: `${count(report.devices, (entry) => entry.status === "new")} neu · ${count(report.devices, (entry) => entry.status === "different")} abweichend`,
          },
          { label: "Objekte", value: String(report.objectCount) },
          {
            label: "Varianten",
            value: `${count(report.variants, (variant) => !variant.exists)} neu · ${count(report.variants, (variant) => variant.newApparatus)} neuer Apparat`,
          },
          {
            label: "Befunde",
            value: `${errors} Fehler · ${warnings} Hinweise`,
            tone: errors > 0 ? "bad" : warnings > 0 ? "accent" : "ok",
          },
        ]}
      />
      {report.blockers.length === 0 ? null : (
        <div className="il-field-error" role="alert">
          <p>Übernahme nicht möglich:</p>
          <ul>
            {report.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      )}
      {report.applied === null ? null : (
        <p role="status">
          {report.applied.devices} Feldgeräte, {report.applied.objects} Objekte,{" "}
          {report.applied.variants} Varianten und {report.applied.structure} Strukturelemente
          angelegt.
          {report.applied.skipped.length === 0
            ? ""
            : ` ${report.applied.skipped.length} nicht übernommen (siehe unten).`}
        </p>
      )}

      <details>
        <summary>Struktur ({report.structure.length})</summary>
        <ul className="app-plain-list">
          {report.structure.map((item) => (
            <li key={`${item.kind}-${item.label}`}>
              {STRUCTURE_LABEL[item.kind]} <span className="il-mono">{item.label}</span>{" "}
              <Tag>{item.exists ? "vorhanden" : "neu"}</Tag>
            </li>
          ))}
        </ul>
      </details>

      {report.variants.length === 0 ? null : (
        <details>
          <summary>Varianten als Projektvorlagen ({report.variants.length})</summary>
          <TableScroll label="Varianten">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Vorlage</th>
                  <th scope="col">Geräte</th>
                  <th scope="col">Objekte</th>
                  <th scope="col">Stand</th>
                </tr>
              </thead>
              <tbody>
                {report.variants.map((variant, index) => (
                  <tr key={`${variant.label}-${index}`}>
                    <td className="il-mono app-nowrap">{variant.label}</td>
                    <td>{variant.deviceCount}</td>
                    <td>{variant.objectCount}</td>
                    <td>
                      {variant.newApparatus ? (
                        <Flag kind="deviation">neuer Apparat, B4-Antrag</Flag>
                      ) : (
                        <Tag>{variant.exists ? "vorhanden" : "neu"}</Tag>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      )}

      <details open>
        <summary>Feldgeräte ({report.devices.length})</summary>
        <div className="app-actions" role="group" aria-label="Feldgeräte filtern">
          {(["all", "new", "different", "same", "only-infralink"] as const).map((status) => (
            <Chip key={status} active={filter === status} onClick={() => setFilter(status)}>
              {status === "all" ? "Alle" : STATUS_LABEL[status]} (
              {status === "all"
                ? report.devices.length
                : count(report.devices, (entry) => entry.status === status)}
              )
            </Chip>
          ))}
        </div>
        <TableScroll label="Feldgeräte">
          <table className="il-table app-table">
            <thead>
              <tr>
                <th scope="col">Feldgerät</th>
                <th scope="col">GA-Gerät</th>
                <th scope="col">Vorlage</th>
                <th scope="col">Stand</th>
                <th scope="col">Abweichungen</th>
              </tr>
            </thead>
            <tbody>
              {devices.slice(0, LIST_LIMIT).map((entry, index) => (
                // Die Datei kann einen Namen doppelt enthalten (PR-01).
                <tr key={`${entry.name}-${index}`}>
                  <td className="il-mono">{entry.name}</td>
                  <td className="il-mono">{entry.gaDevice}</td>
                  <td className="il-mono app-nowrap">{entry.template}</td>
                  <td>
                    <Tag>{STATUS_LABEL[entry.status]}</Tag>
                  </td>
                  <td>
                    {entry.differences.length === 0 ? null : (
                      <details>
                        <summary>{entry.differences.length} Felder</summary>
                        <ul className="app-plain-list">
                          {entry.differences.map((difference) => (
                            <li key={difference.key}>
                              <span className="il-mono">{difference.key.split("|")[0]}</span>{" "}
                              {FIELD_LABEL.get(difference.field) ?? difference.field}: Datei «
                              {difference.file}», InfraLink «{difference.infralink}»
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        {devices.length > LIST_LIMIT ? (
          <p className="il-field-hint">
            {devices.length - LIST_LIMIT} weitere; die Zusammenfassung zählt alle.
          </p>
        ) : null}
        {count(report.devices, (entry) => entry.status === "different") > 0 ? (
          <p className="il-field-hint">
            Abweichende Feldgeräte bleiben in diesem Schritt unverändert; die Wahl pro Feld folgt
            (ADR 0007).
          </p>
        ) : null}
      </details>

      {report.issues.length === 0 ? null : (
        <details>
          <summary>
            Befunde ({errors} Fehler, {warnings} Hinweise)
          </summary>
          <TableScroll label="Befunde">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Blatt</th>
                  <th scope="col">Zeile</th>
                  <th scope="col">Art</th>
                  <th scope="col">Meldung</th>
                </tr>
              </thead>
              <tbody>
                {report.issues.slice(0, LIST_LIMIT).map((issue, index) => (
                  <tr key={`${issue.sheet}-${issue.row}-${index}`}>
                    <td>{issue.sheet}</td>
                    <td className="il-mono">{issue.row}</td>
                    <td>
                      <Tag>{issue.severity === "error" ? "Fehler" : "Hinweis"}</Tag>
                    </td>
                    <td>{issue.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      )}

      {report.applied === null || report.applied.skipped.length === 0 ? null : (
        <details open>
          <summary>Nicht übernommen ({report.applied.skipped.length})</summary>
          <ul className="app-plain-list">
            {report.applied.skipped.map((entry, index) => (
              <li key={`${entry.name}-${index}`}>
                <span className="il-mono">{entry.name}</span>: {entry.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
