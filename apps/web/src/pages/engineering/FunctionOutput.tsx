import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { functionChanges, functionSections } from "@infralink/domain";
import type { FunctionBlock, FunctionItem } from "@infralink/domain";
import type { Functions, Report } from "../../api/function-queries.ts";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { functionsQuery, reportQuery } from "../../api/function-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Field } from "../../design-system/index.ts";
import { downloadBlob } from "../../exports/download.ts";
import { functionDocument } from "./function-edit.ts";

type Props = {
  scope: ControllerScope;
  selected: Report | null;
  disabled: boolean;
};
export function FunctionOutput({ scope, selected, disabled }: Props) {
  const client = useQueryClient();
  const download = useMutation({
    mutationFn: async (format: "docx" | "pdf") => {
      if (!selected) {
        return;
      }
      const current = await client.fetchQuery({
        ...functionsQuery(scope),
        retry: false,
        staleTime: 0,
      });
      if (current.project?.id !== selected.projectId) {
        throw new Error("Projekt geändert.");
      }
      const saved =
        current.report?.id === selected.id
          ? current.report
          : await client.fetchQuery({
              ...reportQuery(scope, current.project.id, selected.version),
              retry: false,
              staleTime: 0,
            });
      if (!saved || saved.id !== selected.id) {
        throw new Error("Stand geändert.");
      }
      const { wordFile, pdfFile } = await import("../../exports/document.ts");
      const data = functionDocument(saved, current.blocks);
      const bytes = format === "docx" ? wordFile(data) : await pdfFile(data);
      const type =
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      downloadBlob(
        new Blob([new Uint8Array(bytes)], { type }),
        "Funktionsbeschrieb-" + saved.controllerName + "-v" + saved.version + "." + format,
      );
    },
  });
  if (!selected) {
    return null;
  }
  return (
    <div className="app-eng-actions">
      <Button disabled={disabled || download.isPending} onClick={() => download.mutate("docx")}>
        Word (DOCX)
      </Button>
      <Button disabled={disabled || download.isPending} onClick={() => download.mutate("pdf")}>
        PDF
      </Button>
      {download.isError ? (
        <p role="alert" className="il-field-error">
          {problemOf(download.error)?.message ??
            "Ausgabe fehlgeschlagen. Stand prüfen und erneut versuchen."}
        </p>
      ) : null}
    </div>
  );
}

export function FunctionComparison({
  scope,
  view,
  items,
  blocks,
  version,
}: {
  scope: ControllerScope;
  view: Functions;
  items: Array<FunctionItem>;
  blocks: Array<FunctionBlock>;
  version: number;
}) {
  const [requested, choose] = useState<number>();
  const from = view.history.some((h) => h.version === requested) ? requested : undefined;
  const [page, setPage] = useState(0);
  const before = useQuery(reportQuery(scope, view.project?.id, from));
  const changes =
    from && !before.isError && before.data
      ? functionChanges(
          functionSections(before.data.items, blocks),
          functionSections(items, blocks),
        )
      : [];
  const limit = 40,
    active = Math.max(0, Math.min(page, Math.ceil(changes.length / limit) - 1));
  if (!view.history.length) {
    return null;
  }
  return (
    <div className="app-eng-stack">
      <Field
        label="Vergleichen mit"
        options={[
          { value: "", label: "Kein Vergleich" },
          ...view.history.map((h) => ({
            value: String(h.version),
            label: "Fassung v" + h.version,
          })),
        ]}
        value={from ? String(from) : ""}
        onChange={(e) => {
          choose(Number(e.target.value) || undefined);
          setPage(0);
        }}
      />
      {from && before.isError ? (
        <p role="alert">
          Vergleich nicht verfügbar.{" "}
          <Button onClick={() => void before.refetch()}>Erneut laden</Button>
        </p>
      ) : from && before.data ? (
        changes.length ? (
          <div className="app-table-scroll" role="region" aria-label="Änderungen" tabIndex={0}>
            <table className="il-table app-table app-eng-diff">
              <caption>Änderungen gegenüber v{from}</caption>
              <thead>
                <tr>
                  <th>Funktion</th>
                  <th>Feld</th>
                  <th>v{from}</th>
                  <th>{version ? "v" + version : "Entwurf"}</th>
                </tr>
              </thead>
              <tbody>
                {changes.slice(active * limit, (active + 1) * limit).map((c) => (
                  <tr key={c.key}>
                    <td>{c.name}</td>
                    <td>{c.label}</td>
                    <td>{c.before}</td>
                    <td>{c.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {changes.length > limit ? (
              <div className="app-eng-actions">
                <Button disabled={!active} onClick={() => setPage(active - 1)}>
                  Zurück
                </Button>
                Seite {active + 1} von {Math.ceil(changes.length / limit)}
                <Button
                  disabled={(active + 1) * limit >= changes.length}
                  onClick={() => setPage(active + 1)}
                >
                  Weiter
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <p role="status">Keine Unterschiede.</p>
        )
      ) : null}
    </div>
  );
}
