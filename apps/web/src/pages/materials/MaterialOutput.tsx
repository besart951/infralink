import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { err, ok } from "@infralink/domain";
import { materialKey, materialPreview } from "../../api/material-queries.ts";
import type { Materials, MaterialReport } from "../../api/material-queries.ts";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { Button, Field } from "../../design-system/index.ts";
import { downloadBlob } from "../../exports/download.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { SheetView } from "../engineering/SheetView.tsx";
import type { SheetSelection } from "../engineering/SheetView.tsx";
type History = Materials["history"];
export const versionOptions = (history: History) =>
  history.map((h) => ({
    value: String(h.version),
    label:
      "v" +
      h.version +
      " · " +
      h.name +
      " · " +
      h.by +
      " · " +
      new Date(h.at).toLocaleDateString("de-CH"),
  }));
export function MaterialOutput({
  scope,
  report,
  history,
  archived,
  disabled,
}: {
  scope: ProjectScope;
  report: Pick<MaterialReport, "name" | "version">;
  history: History;
  archived: boolean;
  disabled: boolean;
}) {
  const [comparison, choose] = useState("");
  const prior = history.filter((h) => h.version < report.version);
  const revision = prior.find((h) => String(h.version) === comparison)?.version;
  const [selection, browse] = useState<SheetSelection>({ tab: "Material", q: "", offset: 0 });
  const options = {
    ...selection,
    version: archived ? report.version : undefined,
    before: revision,
  };
  const table = useQuery({
    ...materialPreview(scope, options),
    placeholderData: (prev) =>
      prev?.report.version === report.version && prev.before === (revision ?? null)
        ? prev
        : undefined,
  });
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: materialKey(scope.tenantId) });
  const current =
    table.data?.report.version === report.version && table.data.before === (revision ?? null)
      ? table.data
      : undefined;
  const download = useMutation({
    mutationFn: async () => {
      const fresh = await client.fetchQuery(materialPreview(scope, { ...options, file: true }));
      if (!current || fresh.report.id !== current.report.id || fresh.before !== current.before) {
        await refresh();
        return err("Stand geändert. Bitte Auszug erneut prüfen.");
      }
      const { stableWorkbook } = await import("../../exports/tabular.ts");
      const bytes = await stableWorkbook(
        fresh.sheets.map((s) => ({
          name: s.name,
          columns: s.columns,
          rows: s.rows.map((r) => r.values),
        })),
      );
      downloadBlob(
        new Blob([new Uint8Array(bytes)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        "Material-v" + report.version + (revision ? "-ab-v" + revision : "") + ".xlsx",
      );
      return ok(true);
    },
    onError: refresh,
  });
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <strong>
          {report.name} · v{report.version}
        </strong>
        <Button
          variant="primary"
          disabled={
            disabled || download.isPending || !current || table.isError || table.isPlaceholderData
          }
          onClick={() => download.mutate()}
        >
          {download.isPending ? "Wird erstellt …" : "Excel herunterladen"}
        </Button>
      </div>
      {prior.length ? (
        <Field
          label="Mengen vergleichen mit"
          value={String(revision ?? "")}
          options={[{ value: "", label: "Ohne Vergleich" }, ...versionOptions(prior)]}
          onChange={(e) => {
            download.reset();
            choose(e.target.value);
            browse({ tab: e.target.value ? "Mengenänderung" : "Material", q: "", offset: 0 });
          }}
        />
      ) : null}
      {download.data && !download.data.ok ? <p role="alert">{download.data.error}</p> : null}
      {download.isError ? (
        <p role="alert" className="il-field-error">
          Ausgabe fehlgeschlagen. Stand und Leserecht erneut prüfen.
        </p>
      ) : null}
      {table.isError ? (
        <LoadError error={table.error} onRetry={() => void table.refetch()} />
      ) : !current ? (
        <p role="status">Materialstand wird geladen …</p>
      ) : (
        <>
          {revision ? (
            <p>
              v{revision} → v{report.version} · Positive Werte zeigen Mehrmengen, negative Werte
              Mindermengen. Die Mengenarten bleiben getrennt.
            </p>
          ) : null}
          <SheetView
            sheets={current.sheets}
            selection={selection}
            browse={browse}
            waiting={table.isPlaceholderData}
          />
        </>
      )}
    </div>
  );
}
