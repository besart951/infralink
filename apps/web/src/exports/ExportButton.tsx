import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { Button, Dialog } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";

type Job = Awaited<ReturnType<typeof fetchJob>>;

async function fetchJob(tenantId: string, id: string) {
  return unwrap(
    await api.GET("/export-jobs/{id}", {
      params: { path: { id }, header: tenantHeader(tenantId) },
    }),
  );
}

/** Fertige Datei holen und speichern; der Server nennt Dateiname und Typ. */
async function download(tenantId: string, job: Job): Promise<void> {
  const outcome = await api.GET("/export-jobs/{id}/file", {
    params: { path: { id: job.id }, header: tenantHeader(tenantId) },
    parseAs: "blob",
  });
  const blob = unwrap(outcome);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = job.fileName ?? "Export";
  link.click();
  // Sofortiges Freigeben kann den Download in manchen Browsern abbrechen.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function failure(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/**
 * Startet einen Exportauftrag und lädt die Datei, sobald sie fertig ist (Pflichtenheft Kapitel 6, NFA-104).
 * Während der Auftrag läuft, zeigt der Knopf den Fortschritt; eine Statuszeile sagt ihn Screenreadern an.
 */
export function ExportButton({
  tenantId,
  label,
  request,
  variant,
  accessibleName,
  confirmation,
}: {
  readonly tenantId: string;
  readonly label: string;
  /** Name für Screenreader, wenn der sichtbare Text allein nicht reicht (z. B. in Tabellenzeilen). */
  readonly accessibleName?: string;
  readonly confirmation?: {
    readonly title: string;
    readonly action: string;
    readonly content: ReactNode;
  };
  readonly request: () => Promise<Job>;
  readonly variant?: "primary" | "secondary" | "ghost";
}) {
  const notify = useNotify();
  const [confirming, setConfirming] = useState(false);
  const [jobId, setJobId] = useState<string>();
  const handled = useRef<string>(undefined);
  const start = useMutation({
    mutationFn: request,
    onSuccess: (job) => setJobId(job.id),
    onError: (error: unknown) => notify(failure(error), "bad"),
  });
  const job = useQuery({
    queryKey: ["tenant", tenantId, "export-job", jobId],
    queryFn: async () => fetchJob(tenantId, jobId ?? ""),
    enabled: jobId !== undefined,
    retry: 2,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "done" || status === "failed" || query.state.status === "error"
        ? false
        : 500;
    },
  });
  const current = job.data;
  const settled = current?.status === "done" || current?.status === "failed" || job.isError;
  const running = start.isPending || (jobId !== undefined && !settled);
  // Nur Start und Ende ansagen, nicht jeden Fortschrittsschritt.
  const announcement = running
    ? `${label} gestartet`
    : current?.status === "failed" || job.isError
      ? `${label} fehlgeschlagen`
      : current?.status === "done"
        ? `${label} fertig`
        : "";

  useEffect(() => {
    if (job.isError && jobId !== undefined && handled.current !== jobId) {
      handled.current = jobId;
      notify(failure(job.error), "bad");
      return;
    }
    if (current === undefined || handled.current === current.id) {
      return;
    }
    if (current.status === "done") {
      handled.current = current.id;
      download(tenantId, current).then(
        () => notify(`${current.fileName ?? "Datei"} heruntergeladen`, "ok"),
        (error: unknown) => notify(failure(error), "bad"),
      );
    } else if (current.status === "failed") {
      handled.current = current.id;
      notify(current.error ?? "Der Export ist fehlgeschlagen.", "bad");
    }
  }, [current, job.isError, job.error, jobId, tenantId, notify]);

  return (
    <>
      <Button
        variant={variant}
        aria-haspopup={confirmation ? "dialog" : undefined}
        // aria-disabled statt disabled: der Fokus bleibt auf dem Knopf, während der Auftrag läuft.
        aria-disabled={running}
        aria-label={running ? undefined : accessibleName}
        onClick={() => {
          if (running) {
            return;
          }
          if (confirmation) {
            setConfirming(true);
          } else {
            start.mutate();
          }
        }}
      >
        {running ? `${label} … ${current?.progress ?? 0} %` : label}
      </Button>
      <span className="il-visually-hidden" role="status">
        {announcement}
      </span>
      {confirming && confirmation ? (
        <Dialog
          open
          title={confirmation.title}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button data-autofocus onClick={() => setConfirming(false)}>
                Abbrechen
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirming(false);
                  start.mutate();
                }}
              >
                {confirmation.action}
              </Button>
            </>
          }
        >
          {confirmation.content}
        </Dialog>
      ) : null}
    </>
  );
}
