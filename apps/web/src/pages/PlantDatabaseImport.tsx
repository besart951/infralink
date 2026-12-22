import { isPlantDatabaseChange } from "@infralink/domain";
import { useTablePage } from "../shell/use-table-page.tsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { structureKey } from "../api/structure-queries.ts";
import { Button, Field, MetaBar, Tag } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";
import { TableScroll } from "../shell/TableScroll.tsx";

/** Die Zusammenfassung zählt alle Zeilen, die Tabellen zeigen jeweils eine Seite. */
const LIST_LIMIT = 200;

const ACTION_LABEL = {
  create: "neu",
  update: "geändert",
  unchanged: "unverändert",
  conflict: "Konflikt",
} as const;

const CHANGE_LABEL: ReadonlyMap<string, string> = new Map([
  ["name", "Bezeichnung"],
  ["roomNumber", "Raum"],
  ["iwsCode", "IWS"],
  ["remark", "Bemerkung"],
  ["importIssue", "Markierung"],
  ["numberStatus", "bestätigt"],
  ["fromPlantDatabase", "Stammdaten aus Anlagedatenbank übernehmen"],
]);

async function send(tenantId: string, file: File, checksum?: string) {
  const form = new FormData();
  form.append("file", file);
  // Multipart: der Client sendet das FormData unverändert, der Browser setzt die Grenze im Content-Type.
  const options = {
    params: { header: tenantHeader(tenantId) },
    body: { file: "" },
    bodySerializer: () => form,
  };
  return unwrap(
    checksum === undefined
      ? await api.POST("/imports/plant-database/preview", options)
      : await api.POST("/imports/plant-database", {
          ...options,
          params: { ...options.params, query: { checksum } },
        }),
  );
}

type Report = Awaited<ReturnType<typeof send>>;

/**
 * Import der Anlagedatenbank (FA-202, Pflichtenheft 6): Datei wählen, Prüfbericht ansehen, dann übernehmen.
 * Vorschau und Übernahme rechnen aus derselben Datei; geschrieben wird erst nach «Übernehmen».
 */
export function PlantDatabaseImport({ tenantId }: { readonly tenantId: string }) {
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
    }) => send(tenantId, selected, checksum),
    onSuccess: async (result) => {
      setReport(result);
      setError(undefined);
      if (result.applied) {
        await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
        notify(
          `Anlagedatenbank übernommen: ${result.summary.cabinets.create} Schaltschränke und ${result.summary.plants.create} Anlagen neu`,
          "ok",
        );
      }
    },
    onError: (failure) => {
      setReport(undefined);
      setError(problemOf(failure)?.message ?? "Keine Verbindung. Bitte erneut versuchen.");
    },
  });

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file !== undefined) {
      setReport(undefined);
      setError(undefined);
      run.mutate({ selected: file });
    }
  }

  return (
    <>
      <div className="app-section-head">
        <h2 className="il-panel-label" id="import-title">
          Import Anlagedatenbank
        </h2>
      </div>
      <form className="app-form app-import" aria-labelledby="import-title" onSubmit={preview}>
        <fieldset className="app-fieldset app-form" disabled={run.isPending}>
          <Field
            label="Datei"
            type="file"
            accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hint="Excel-Datei mit dem Blatt «Anlagen aktiv». Zuerst erscheint der Prüfbericht; übernommen wird erst danach."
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
            {report !== undefined && !report.applied && file !== undefined ? (
              <Button
                variant="primary"
                disabled={run.isPending}
                onClick={() => run.mutate({ selected: file, checksum: report.checksum })}
              >
                Übernehmen
              </Button>
            ) : null}
          </div>
        </fieldset>
        {run.isPending ? <progress aria-label="Datei wird verarbeitet" /> : null}
      </form>
      {report === undefined ? null : (
        <ImportReport key={report.applied ? "applied" : "preview"} report={report} />
      )}
    </>
  );
}

function ImportReport({ report }: { readonly report: Report }) {
  const { summary } = report;
  const changes = [
    ...report.cabinets.map((entry) => ({ ...entry, kind: "Schaltschrank" })),
    ...report.plants.map((entry) => ({ ...entry, kind: "Anlage" })),
  ].filter((entry) => isPlantDatabaseChange(entry.action));
  const marked = changes.filter((entry) => entry.issue !== null);
  const errorPage = useTablePage(report.errors, "Fehler", LIST_LIMIT);
  const markedPage = useTablePage(marked, "Markierte Änderungen", LIST_LIMIT);
  const changePage = useTablePage(changes, "Neu und geändert", LIST_LIMIT);
  const missingPage = useTablePage(report.missing, "Fehlen im Import", LIST_LIMIT);
  return (
    <section className="app-report" aria-labelledby="report-title">
      <h3 id="report-title" className="app-section-title">
        {report.applied ? "Übernommen" : "Prüfbericht (noch nicht übernommen)"}
      </h3>
      <MetaBar
        items={[
          { label: "Gebäudegruppen neu", value: String(summary.buildingGroups) },
          { label: "IWS-Codes neu", value: String(summary.iwsCodes) },
          {
            label: "Schaltschränke",
            value: `${summary.cabinets.create} neu · ${summary.cabinets.update} geändert`,
          },
          {
            label: "Anlagen",
            value: `${summary.plants.create} neu · ${summary.plants.update} geändert`,
          },
          {
            label: "Markierte Änderungen",
            value: String(summary.marked),
            tone: summary.marked > 0 ? "accent" : undefined,
          },
          { label: "Fehlen im Import", value: String(summary.missing) },
          {
            label: "Fehler",
            // Konflikte stehen schon in den Fehlern (mit Zeilennummer).
            value: String(summary.errors),
            tone: summary.errors > 0 ? "bad" : "ok",
          },
        ]}
      />
      {summary.plants.conflict > 0 ? (
        <p className="app-note">
          Anlagen mit Zuordnungskonflikt · {summary.plants.conflict}{" "}
          {summary.plants.conflict === 1 ? "Zeile" : "Zeilen"} ausgeschlossen. Die Excel-Zeilen
          stehen unter «Fehler».
        </p>
      ) : null}
      {errorPage.navigation}
      {report.errors.length === 0 ? null : (
        <TableScroll label="Fehler">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">
              Fehler (werden nicht übernommen)
            </caption>
            <thead>
              <tr>
                <th scope="col">Zeile</th>
                <th scope="col">Meldung</th>
              </tr>
            </thead>
            <tbody>
              {errorPage.items.map((entry) => (
                <tr key={`${entry.row}-${entry.message}`}>
                  <td className="il-mono">{entry.row}</td>
                  <td>{entry.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {markedPage.navigation}
      {marked.length === 0 ? null : (
        <TableScroll label="Markierte Änderungen">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">Markierte Änderungen</caption>
            <thead>
              <tr>
                <th scope="col">Zeile</th>
                <th scope="col">Nummer</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Markierung</th>
              </tr>
            </thead>
            <tbody>
              {markedPage.items.map((entry) => (
                <tr key={`${entry.kind}-${entry.number}-${entry.row}`}>
                  <td className="il-mono">{entry.row}</td>
                  <td className="il-mono">{entry.number}</td>
                  <td>{entry.name}</td>
                  <td>{entry.issue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {changePage.navigation}
      {changes.length === 0 ? (
        <p>Keine Änderungen gegenüber dem Bestand.</p>
      ) : (
        <TableScroll label="Neu und geändert">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">Neu und geändert</caption>
            <thead>
              <tr>
                <th scope="col">Zeile</th>
                <th scope="col">Art</th>
                <th scope="col">Nummer</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {changePage.items.map((entry) => (
                <tr key={`${entry.kind}-${entry.number}-${entry.row}`}>
                  <td className="il-mono">{entry.row}</td>
                  <td>{entry.kind}</td>
                  <td className="il-mono">{entry.number}</td>
                  <td>{entry.name}</td>
                  <td>
                    <Tag>{ACTION_LABEL[entry.action]}</Tag>{" "}
                    {entry.changes.map((change) => CHANGE_LABEL.get(change) ?? change).join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {missingPage.navigation}
      {report.missing.length === 0 ? null : (
        <p className="app-note">
          In InfraLink, aber nicht in der Datei (bleiben bestehen):{" "}
          {missingPage.items.map((entry) => entry.label).join(", ")}
        </p>
      )}
    </section>
  );
}
