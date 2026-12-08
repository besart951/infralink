import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { catalogKey } from "../../api/catalog-queries.ts";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { Button, Field, MetaBar, Tag } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { changeText } from "./CatalogUsage.tsx";
import { failureText, rangeLabel } from "./shared.ts";

const LIST_LIMIT = 200;

async function send(tenantId: string, file: File, label: string | undefined) {
  const form = new FormData();
  form.append("file", file);
  if (label !== undefined) {
    form.append("label", label);
  }
  // Multipart: der Client sendet das FormData unverändert, der Browser setzt die Grenze im Content-Type.
  const options = {
    params: { header: tenantHeader(tenantId) },
    body: { file: "" },
    bodySerializer: () => form,
  };
  return unwrap(
    label === undefined
      ? await api.POST("/catalog-imports/preview", options)
      : await api.POST("/catalog-imports", options),
  );
}

type Report = Awaited<ReturnType<typeof send>>;

/**
 * Import der B5-Mastervorlage (Pflichtenheft 6.3): Datei prüfen, Unterschiede zur aktuellen Version ansehen, dann
 * als Entwurf übernehmen. Veröffentlicht wird der Entwurf danach unter «Versionen» (FA-403).
 */
export function CatalogImport({ tenantId }: { readonly tenantId: string }) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [file, setFile] = useState<File>();
  const [label, setLabel] = useState("");
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState<string>();

  const run = useMutation({
    mutationFn: async (variables: { readonly selected: File; readonly label?: string }) =>
      send(tenantId, variables.selected, variables.label),
    onSuccess: async (result) => {
      setReport(result);
      setError(undefined);
      if (result.version !== null) {
        await queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
        notify(
          `Entwurf «${result.version.label}» angelegt. Veröffentlichen unter «Versionen».`,
          "ok",
        );
      }
    },
    onError: (failure) => setError(failureText(failure)),
  });

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file !== undefined) {
      run.mutate({ selected: file });
    }
  }

  const canApply = report !== undefined && report.version === null && file !== undefined;
  return (
    <>
      <form className="app-form app-import" aria-label="Import Mastervorlage" onSubmit={preview}>
        <Field
          label="B5-Mastervorlage"
          type="file"
          accept=".xlsx,.xlsm"
          hint="Gelesen werden «Definition AT Funktionen», B2, B3, B4 und «Abgleich_Hierarchie B4». Zuerst erscheint der Prüfbericht."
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
      {report === undefined ? null : <ImportReport report={report} />}
      {canApply ? (
        <form
          className="app-form app-import"
          aria-label="Als Entwurf übernehmen"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim() !== "") {
              run.mutate({ selected: file, label: label.trim() });
            }
          }}
        >
          <Field
            label="Bezeichnung der neuen Version"
            value={label}
            required
            maxLength={120}
            placeholder="z. B. Master V2.2.3"
            onChange={(event) => setLabel(event.target.value)}
          />
          <div className="app-actions">
            <Button type="submit" variant="primary" disabled={label.trim() === "" || run.isPending}>
              Als Entwurf übernehmen
            </Button>
          </div>
        </form>
      ) : null}
    </>
  );
}

function ImportReport({ report }: { readonly report: Report }) {
  const { templates, combinations } = report;
  const combinationRows = [
    ...combinations.added.map((entry) => ({ ...entry, action: "neu" })),
    ...combinations.reactivated.map((entry) => ({ ...entry, action: "wieder aktiv" })),
    ...combinations.retiring.map((entry) => ({ ...entry, action: "auslaufend" })),
    ...combinations.keptFromRequests.map((entry) => ({
      ...entry,
      action: "aus Antrag, bleibt",
    })),
  ];
  return (
    <section className="app-report" aria-labelledby="catalog-report-title">
      <h3 id="catalog-report-title" className="app-section-title">
        {report.version === null
          ? "Prüfbericht (noch nicht übernommen)"
          : `Übernommen als Entwurf «${report.version.label}»`}
      </h3>
      <MetaBar
        items={[
          {
            label: "Vorlagen",
            value: `${report.counts.templates} · ${templates.added.length} neu · ${templates.changed.length} geändert · ${templates.removed.length} entfernt`,
          },
          {
            label: "B4-Kombinationen",
            value: `${report.counts.combinations} · ${combinations.added.length} neu · ${combinations.retiring.length} auslaufend`,
          },
          { label: "Anlageart-Bereiche", value: String(report.counts.plantCodeRanges) },
          { label: "Zustandstexte B2", value: String(report.counts.stateTexts) },
          { label: "Meldeklassen B3", value: String(report.counts.notificationClasses) },
          {
            label: "Hinweise",
            value: String(report.issues.length),
            tone: report.issues.length > 0 ? "accent" : "ok",
          },
        ]}
      />
      {templates.added.length === 0 && templates.removed.length === 0 ? null : (
        <p className="app-note">
          {templates.added.length === 0 ? "" : `Neu: ${templates.added.join(", ")}. `}
          {templates.removed.length === 0
            ? ""
            : `Entfernt (bestehende Geräte behalten ihre Version): ${templates.removed.join(", ")}.`}
        </p>
      )}
      {templates.changed.length === 0 ? null : (
        <TableScroll label="Geänderte Vorlagen">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">Geänderte Vorlagen</caption>
            <thead>
              <tr>
                <th scope="col">Muster</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Unterschiede</th>
              </tr>
            </thead>
            <tbody>
              {templates.changed.slice(0, LIST_LIMIT).map((entry) => (
                <tr key={entry.pattern}>
                  <td className="il-mono">{entry.pattern}</td>
                  <td>
                    {entry.title}
                    {entry.titleChanged ? <Tag>neu benannt</Tag> : null}
                  </td>
                  <td>{entry.changes.map(changeText).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {combinationRows.length === 0 ? null : (
        <TableScroll label="Geänderte B4-Kombinationen">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">
              Geänderte B4-Kombinationen
              {combinationRows.length > LIST_LIMIT
                ? ` (erste ${LIST_LIMIT} von ${combinationRows.length})`
                : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">Anlageart</th>
                <th scope="col">Anlageteil</th>
                <th scope="col">Apparat</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {combinationRows.slice(0, LIST_LIMIT).map((entry) => (
                <tr key={`${entry.from}-${entry.systemPart}-${entry.apparatus}`}>
                  <td className="il-mono">{rangeLabel(entry)}</td>
                  <td className="il-mono">{entry.systemPart}</td>
                  <td className="il-mono">{entry.apparatus}</td>
                  <td>
                    <Tag>{entry.action}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {report.issues.length === 0 ? null : (
        <TableScroll label="Hinweise">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">
              Hinweise (Zeilen wurden übersprungen)
            </caption>
            <thead>
              <tr>
                <th scope="col">Blatt</th>
                <th scope="col">Zeile</th>
                <th scope="col">Meldung</th>
              </tr>
            </thead>
            <tbody>
              {report.issues.slice(0, LIST_LIMIT).map((entry) => (
                <tr key={`${entry.sheet}-${entry.row}-${entry.message}`}>
                  <td>{entry.sheet}</td>
                  <td className="il-mono">{entry.row}</td>
                  <td>{entry.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </section>
  );
}
