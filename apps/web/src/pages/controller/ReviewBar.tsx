import type { ControllerAction } from "@infralink/domain";
import { blockingFindings, suggestRevisionName } from "@infralink/domain";
import { Deliveries } from "../ede/Deliveries.tsx";
import { Instances } from "../ede/Instances.tsx";
import { AcceptanceCheck } from "../acceptance/AcceptanceCheck.tsx";
import { acceptanceQuery } from "../../api/acceptance-queries.ts";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import type { FindingDto, ReviewStateDto } from "../../api/review-queries.ts";
import { reviewKey } from "../../api/review-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Dialog, Field, MetaBar, Icon } from "../../design-system/index.ts";
import { ExportButton } from "../../exports/ExportButton.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import {
  actionInfo,
  checkOf,
  openDeviationSummary,
  severityLabel,
  statusLabel,
  statusTone,
} from "./review-labels.ts";

function failure(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/** Stabile Schlüssel auch für gleichlautende Befunde (PR-15 mit zwei offenen ???). */
function findingRows(
  findings: ReadonlyArray<FindingDto>,
): ReadonlyArray<{ readonly key: string; readonly finding: FindingDto }> {
  const seen = new Map<string, number>();
  return findings.map((finding) => {
    const base = `${finding.rule}|${finding.target.fieldDevice ?? ""}|${finding.target.objectName ?? ""}|${finding.message}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { key: `${base}|${count}`, finding };
  });
}

/** Befunde als Liste mit Regel, Ort und Hinweis (Prüfbericht, FA-702). */
export function FindingList({
  findings,
  actions,
}: {
  readonly findings: ReadonlyArray<FindingDto>;
  readonly actions?: (finding: FindingDto) => ReactNode;
}) {
  return (
    <ul className="app-review-findings">
      {findingRows(findings).map(({ key, finding }) => (
        <li key={key}>
          <span className="il-mono">{finding.rule}</span>{" "}
          <span className="app-review-severity">{severityLabel(finding.severity)}</span>{" "}
          {finding.message}
          {finding.target.objectName === undefined &&
          finding.target.fieldDevice === undefined ? null : (
            <span className="il-mono app-review-target">
              {finding.target.objectName ?? finding.target.fieldDevice}
            </span>
          )}
          {actions?.(finding)}
          <span className="app-review-hint">{finding.hint}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Status des Controllers und erlaubte Übergänge (Pflichtenheft 2.4, FA-701). Welche Knöpfe erscheinen, sagt der
 * Server; er prüft jeden Übergang noch einmal.
 */
export function ReviewBar({
  acceptanceLink,
  editing = false,
  tenantId,
  controllerId,
  gaDevice,
  state,
  panelOpen,
  panelId,
  onTogglePanel,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly gaDevice: string;
  readonly acceptanceLink?: ReactNode;
  readonly editing?: boolean;
  readonly state: ReviewStateDto;
  readonly panelOpen: boolean;
  /** `id` der Prüfansicht für `aria-controls`. */
  readonly panelId: string;
  readonly onTogglePanel: () => void;
}) {
  const [action, setAction] = useState<ControllerAction>();
  const { total: openDeviations, details } = openDeviationSummary(state);
  const primaryAction = state.actions.find((entry) => actionInfo(entry).kind !== "reject");
  return (
    <div className="app-review-bar">
      <MetaBar
        items={[
          {
            label: "Status",
            value: statusLabel(state.controller.status),
            tone: statusTone(state.controller.status),
          },
          { label: "Revisionen", value: state.revisions.length.toLocaleString("de-CH") },
          { label: "Kommentare offen", value: state.openComments.toLocaleString("de-CH") },
          {
            label: "Abweichungen offen",
            value: `${openDeviations.toLocaleString("de-CH")} (${details})`,
            tone: openDeviations > 0 ? "accent" : undefined,
          },
        ]}
      />
      <div className="app-actions">
        <Button
          aria-expanded={panelOpen}
          aria-controls={panelOpen ? panelId : undefined}
          onClick={onTogglePanel}
        >
          {panelOpen ? "Prüfansicht schliessen" : "Prüfansicht"}
        </Button>
        {state.actions.map((entry) => {
          const info = actionInfo(entry);
          return (
            <Button
              key={entry}
              variant={editing || entry !== primaryAction ? "secondary" : "primary"}
              onClick={() => setAction(entry)}
            >
              {info.label}
              {info.kind === "reject" ? null : <Icon name="arrow" />}
            </Button>
          );
        })}
      </div>
      <div className="app-controller-exports" role="group" aria-label="Instanzen und Export">
        {state.canReadHistory ? (
          <>
            <Instances key={controllerId} tenantId={tenantId} controllerId={controllerId} />
            <Deliveries
              key={"ede-" + controllerId}
              tenantId={tenantId}
              controllerId={controllerId}
            />
          </>
        ) : null}
        <ExportButton
          tenantId={tenantId}
          accessibleName="CSV exportieren"
          label="CSV"
          variant="ghost"
          request={async () =>
            unwrap(
              await api.POST("/controllers/{id}/exports", {
                params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
                body: { kind: "controller-csv" },
              }),
            )
          }
        />
        <ExportButton
          tenantId={tenantId}
          label="EDE"
          accessibleName="EDE-Prüfausgabe"
          variant="ghost"
          confirmation={{
            title: "EDE-Prüfausgabe für " + gaDevice,
            action: "ZIP erstellen",
            content: (
              <>
                <div>
                  Die ZIP-Datei enthält vier CSV-Dateien zum gespeicherten Stand des gesamten
                  Controllers. Ungespeicherte Änderungen bleiben im Entwurf.
                </div>
                <div>Fehlende Instanznummern erscheinen nur in dieser Datei als Vorschläge.</div>
                <div className="app-note">
                  <strong>Nur zur Prüfung.</strong> Die Freigabe für das Ziel-GMS steht noch aus.
                </div>
              </>
            ),
          }}
          request={async () =>
            unwrap(
              await api.POST("/controllers/{id}/exports", {
                params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
                body: { kind: "controller-ede" },
              }),
            )
          }
        />
      </div>
      {action === undefined || !state.actions.includes(action) ? null : (
        <ActionDialog
          acceptanceLink={acceptanceLink}
          tenantId={tenantId}
          controllerId={controllerId}
          state={state}
          action={action}
          onClose={() => setAction(undefined)}
        />
      )}
    </div>
  );
}

/**
 * Bestätigung eines Übergangs. Einreichen zeigt den Prüfbericht und geht nur ohne blockierende Fehler (FA-702);
 * Freigabe und Abnahme fragen nach dem Namen der Revision (FA-703) und nennen offene Abweichungen (PR-18).
 */
function ActionDialog({
  acceptanceLink,
  tenantId,
  controllerId,
  state,
  action,
  onClose,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly state: ReviewStateDto;
  readonly acceptanceLink: ReactNode;
  readonly action: ControllerAction;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const info = actionInfo(action);
  const approval = useQuery({
    ...acceptanceQuery({ tenantId, controllerId }),
    enabled: action === "accept",
  });
  const [confirmed, confirm] = useState("");
  const locked =
    action === "accept" &&
    (!approval.data?.owner ||
      approval.isError ||
      approval.isFetching ||
      approval.isPaused ||
      approval.data.blocked > 0 ||
      (approval.data.required && confirmed !== approval.data.token));
  const suggestion = suggestRevisionName(
    state.revisions.length,
    action === "accept" ? "acceptance" : "release",
  );
  const [name, setName] = useState(suggestion);
  const [rejected, setRejected] = useState<ReadonlyArray<FindingDto>>([]);
  const [reason, setReason] = useState("");
  const check = checkOf(action);
  const blocking =
    rejected.length > 0
      ? rejected
      : check === undefined
        ? []
        : blockingFindings(state.findings, check);
  const { total: openDeviations, details } = openDeviationSummary(state);
  const nameError = info.kind === "record" && name.trim() === "" ? "Namen eingeben." : undefined;
  const run = useMutation({
    mutationFn: async () => {
      // Die Begründung einer Rückweisung landet als Kommentar am Controller (FA-705).
      if (info.kind === "reject" && reason.trim() !== "") {
        unwrap(
          await api.POST("/controllers/{id}/comments", {
            params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
            body: { text: `Zurückgewiesen: ${reason.trim()}` },
          }),
        );
      }
      return unwrap(
        await api.POST("/controllers/{id}/actions", {
          params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
          body: {
            action,
            version: state.controller.version,
            acceptanceToken: action === "accept" ? approval.data?.token : undefined,
            revisionName: info.kind === "record" ? name.trim() : undefined,
          },
        }),
      );
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: structureKey(tenantId) }),
        queryClient.invalidateQueries({ queryKey: reviewKey(tenantId, controllerId) }),
      ]);
      notify(
        result.revision === null
          ? `Status: ${statusLabel(result.status)}`
          : `${result.revision.name} festgehalten`,
        "ok",
      );
      onClose();
    },
    onError: (error: unknown) => {
      const problem = problemOf(error);
      if (
        action === "accept" &&
        (problem?.code === "ACCEPTANCE_BLOCKED" || problem?.code === "VERSION_CONFLICT")
      ) {
        confirm("");
        void approval.refetch();
      }
      if (problem?.code === "RULES") {
        setRejected(problem.findings);
      }
    },
  });
  return (
    <Dialog
      open
      wide={check !== undefined}
      title={info.label}
      onClose={onClose}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
            {blocking.length > 0 ? "Schliessen" : "Abbrechen"}
          </Button>
          {blocking.length > 0 ? null : (
            <Button
              variant="primary"
              disabled={locked || run.isPending || nameError !== undefined}
              onClick={() => run.mutate()}
            >
              {info.label}
            </Button>
          )}
        </>
      }
    >
      {check === undefined ? null : blocking.length > 0 ? (
        <>
          <p role="alert">
            {blocking.length === 1
              ? "1 Fehler blockiert"
              : `${blocking.length.toLocaleString("de-CH")} Fehler blockieren`}{" "}
            <span className="app-nowrap">die Einreichung (FA-702).</span>
          </p>
          <div role="region" tabIndex={0} aria-label="Blockierende Prüffehler">
            <FindingList findings={blocking} />
          </div>
        </>
      ) : (
        <p>
          Keine blockierenden Prüffehler.{" "}
          {state.findings.length === 1 ? "1 weiterer Prüfbefund bleibt sichtbar." : null}
          {state.findings.length > 1
            ? `${state.findings.length.toLocaleString("de-CH")} weitere Prüfbefunde bleiben sichtbar.`
            : null}
        </p>
      )}
      {action === "accept" ? (
        <AcceptanceCheck
          query={approval}
          link={acceptanceLink}
          confirmed={confirmed}
          confirm={confirm}
        />
      ) : null}
      {info.kind === "record" ? (
        <>
          <Field
            label="Name der Revision"
            value={name}
            maxLength={120}
            required
            onChange={(event) => setName(event.target.value)}
            hint="Der Stand aller Objekte wird unter diesem Namen festgehalten."
            error={nameError}
          />
          {openDeviations > 0 ? (
            <p className="app-review-warning">
              {openDeviations.toLocaleString("de-CH")} Abweichung
              {openDeviations === 1 ? " ist" : "en sind"} noch nicht bestätigt (PR-18). {details}.
              Diese Abweichungen blockieren den Übergang nicht.
            </p>
          ) : null}
          {state.openComments > 0 ? (
            <p className="app-review-warning">
              {state.openComments.toLocaleString("de-CH")} Kommentar
              {state.openComments === 1 ? " ist" : "e sind"} noch offen.
            </p>
          ) : null}
        </>
      ) : null}
      {info.kind === "reject" ? (
        <>
          <p>Der Controller geht zurück zur Bearbeitung.</p>
          <Field
            label="Begründung"
            value={reason}
            maxLength={1900}
            onChange={(event) => setReason(event.target.value)}
            hint="Erscheint als Kommentar am Controller."
          />
        </>
      ) : null}
      {action === "reopen-to-draft" || action === "reopen-to-execution" ? (
        <p>
          Der gesperrte Stand wird wieder bearbeitbar. Die bisherigen Revisionen bleiben erhalten.
        </p>
      ) : null}
      {run.isError && problemOf(run.error)?.code !== "RULES" ? (
        <p className="il-field-error" role="alert">
          {failure(run.error)}
        </p>
      ) : null}
    </Dialog>
  );
}
