import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PlanData, PlanScope } from "../../api/plan-queries.ts";
import { planQuery } from "../../api/plan-queries.ts";
import { Button, Dialog } from "../../design-system/index.ts";
import { inkMap } from "./annotations.ts";
import { downloadBlob } from "../../exports/download.ts";

type Format = "pdf" | "xlsx";

export function PlanOutput({
  scope,
  plan,
  pdf,
  onClose,
}: {
  readonly scope: PlanScope;
  readonly plan: PlanData;
  readonly pdf: PDFDocumentProxy;
  readonly onClose: () => void;
}) {
  const [snapshot] = useState(plan);
  const client = useQueryClient();
  const generate = useMutation({
    mutationFn: async (format: Format) => {
      const current = await client.fetchQuery({ ...planQuery(scope), staleTime: 0, retry: false });
      if (
        current.version !== snapshot.version ||
        JSON.stringify(current.links) !== JSON.stringify(snapshot.links)
      ) {
        return { stale: true };
      }
      const fileName =
        snapshot.fileName.replace(/\.pdf$/i, "") +
        "-Rev-" +
        snapshot.revision.index.replaceAll(/[^a-zA-Z0-9_.-]/g, "_") +
        "-Planung-V" +
        snapshot.version +
        "." +
        format;
      if (format === "xlsx") {
        const { planWorkbook } = await import("./plan-workbook.ts");
        downloadBlob(await planWorkbook(snapshot), fileName);
      } else {
        const { annotatePdf } = await import("./plan-print.ts");
        const bytes = await annotatePdf(await pdf.getData(), snapshot, async (n) => {
          const source = await pdf.getPage(n);
          const { width, height } = source.getViewport({ scale: 1 });
          const viewport = source.getViewport({ scale: 1200 / Math.max(width, height) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await source.render({ canvas, viewport }).promise;
          return inkMap(canvas);
        });
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName);
      }
      return { stale: false };
    },
  });
  const stale = generate.data?.stale || snapshot.version !== plan.version;
  const busy = generate.isPending;
  return (
    <Dialog
      open
      title="Planung exportieren"
      onRequestClose={() => {
        if (!busy) {
          onClose();
        }
      }}
      footer={
        <Button disabled={busy} onClick={onClose}>
          Schliessen
        </Button>
      }
    >
      <div className="app-form">
        <strong>
          {snapshot.fileName} · Rev. {snapshot.revision.index} · Stand {snapshot.version}
        </strong>
        {snapshot.revision.status === "archived" ? (
          <p>Archiviert · Die Ausgabe enthält den damaligen Stand der Geräte und Datenpunkte.</p>
        ) : null}
        <p>
          Markierungen und Listen verwenden dieselben Positionsnummern. Vorschläge bleiben von B5
          und EDE getrennt.
        </p>
        <div className="plan-actions">
          <Button variant="primary" disabled={busy || stale} onClick={() => generate.mutate("pdf")}>
            Markierter Plan (PDF)
          </Button>
          <Button disabled={busy || stale} onClick={() => generate.mutate("xlsx")}>
            Planungslisten (XLSX)
          </Button>
        </div>
        {stale ? (
          <p role="alert">
            Plan oder Feldgeräte wurden geändert. Bitte den aktuellen Stand prüfen und den Export
            neu öffnen.
          </p>
        ) : null}
        {generate.isError ? (
          <p role="alert" className="il-field-error">
            Datei konnte nicht erstellt werden. Bitte Verbindung und Plan prüfen.
          </p>
        ) : null}
        <span role="status">
          {busy
            ? "Datei wird erstellt …"
            : generate.isSuccess && !stale
              ? generate.variables.toUpperCase() + " erstellt."
              : ""}
        </span>
      </div>
    </Dialog>
  );
}
