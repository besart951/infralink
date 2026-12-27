import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { acceptanceKey, acceptanceQuery, saveDecision } from "../../api/acceptance-queries.ts";
import type { AcceptanceView, DecisionInput } from "../../api/acceptance-queries.ts";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Dialog, DraftStatus } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { canApproveCriteria } from "@infralink/domain";
import { actionTitle, description } from "./acceptance-display.ts";
import type { Edit } from "./acceptance-display.ts";
import { decisionInput } from "./decision-input.ts";
import { DecisionFields } from "./DecisionFields.tsx";

const submitText = {
  approve: "Kriterien freigeben",
  report: "Mangel erfassen",
  assess: "Einstufung speichern",
  resolve: "Nachprüfung bestätigen",
  ready: "Behebung melden",
  waive: "Einzelentscheid erteilen",
} as const satisfies Record<DecisionInput["action"], string>;

export function DecisionDialog({
  scope,
  view,
  initial,
  close,
  unavailable,
  done,
}: {
  scope: ControllerScope;
  view: AcceptanceView;
  initial: { selection: Edit; token: string };
  close: () => void;
  unavailable: boolean;
  done: (message: string) => void;
}) {
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const formId = useId();
  const [snapshot, review] = useState(initial);
  const { selection, token } = snapshot;
  const [sourceId, select] = useState(view.previewId ?? "");
  const [dirty, change] = useState(false);
  const [ask, discard] = useState(false);
  const [message, warn] = useState("");
  const extra = selection.action === "approve" && sourceId !== view.previewId;
  const proposal = useQuery({ ...acceptanceQuery(scope, { sourceId }), enabled: extra });
  const preview = extra ? proposal.data?.preview : view.preview;
  const changed = token !== view.token;
  const current =
    "line" in selection ? view.items.find((line) => line.item.id === selection.line.item.id) : null;
  const refresh = () => client.invalidateQueries({ queryKey: acceptanceKey(scope) });
  const save = useMutation({
    gcTime: 0,
    mutationFn: async (body: DecisionInput) => {
      await verifyDraftSession(client, session.data);
      return saveDecision(scope, body);
    },
    onSuccess: async (result) => {
      change(false);
      await refresh();
      done("Gespeichert · Journaleintrag " + result.version + ".");
    },
    onError: () => refresh(),
  });
  const blocked =
    save.isPending ||
    unavailable ||
    changed ||
    (extra &&
      (!preview || proposal.isError || proposal.isFetching || proposal.data?.token !== view.token));
  const cancel = () => {
    if (save.isPending) {
      return;
    }
    if (dirty) {
      discard(true);
    } else {
      close();
    }
  };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) {
      return;
    }
    const form = event.currentTarget;
    for (const field of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input[required],textarea[required]",
    )) {
      if (!field.value.trim()) {
        field.setCustomValidity("Bitte Text eingeben.");
        field.reportValidity();
        return;
      }
    }
    const input = decisionInput(selection, token, new FormData(form));
    if (!input) {
      warn("Mindestens eine vorhandene Prüfart wählen.");
      form.querySelector<HTMLInputElement>('[name="kinds"]')?.focus();
      return;
    }
    save.mutate(input);
  }
  return (
    <>
      <Dialog
        open
        title={actionTitle[selection.action]}
        onRequestClose={cancel}
        footer={
          <>
            <Button onClick={cancel} disabled={save.isPending}>
              Abbrechen
            </Button>
            <Button variant="primary" type="submit" form={formId} disabled={blocked}>
              {submitText[selection.action]}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="app-eng-stack app-accept-form"
          onSubmit={submit}
          onChange={() => {
            change(true);
            warn("");
          }}
          onInput={(event) => {
            for (const field of event.currentTarget.querySelectorAll<
              HTMLInputElement | HTMLTextAreaElement
            >("input[required],textarea[required]")) {
              if (field === event.target) {
                field.setCustomValidity("");
              }
            }
          }}
        >
          <fieldset className="app-eng-stack app-accept-controls" disabled={save.isPending}>
            <DecisionFields
              selection={selection}
              view={view}
              sourceId={sourceId}
              select={select}
              preview={preview}
            />
          </fieldset>
          {extra && proposal.isFetching ? <p role="status">Prüfpunkte werden geladen …</p> : null}
          {extra && proposal.isError ? (
            <p role="alert">
              Übergabe nicht verfügbar.{" "}
              <Button onClick={() => void proposal.refetch()}>Erneut laden</Button>
            </p>
          ) : null}
          {changed && !save.isPending ? (
            <div className="app-accept-change">
              <p role="alert">Der Stand hat sich geändert. Ihre Eingaben sind noch im Tab.</p>
              {current ? (
                <p>
                  Aktuell · {description(current.item)} · {current.hold ?? "Keine Sperre"}{" "}
                  {current.latest?.note}
                </p>
              ) : null}
              {view.criteria ? (
                <p>
                  Prüfkriterien v{view.criteria.version} · {view.criteria.reference} ·{" "}
                  {view.criteria.allowMajor ? "Einzelentscheid zulässig" : "Keine Ausnahme"}
                </p>
              ) : null}
              {current?.trail.at(-1) ? <p>Letzter Eintrag · {current.trail.at(-1)?.note}</p> : null}
              <div className="app-eng-actions">
                {(
                  "line" in selection
                    ? current?.actions[selection.action]
                    : (selection.action === "approve"
                        ? canApproveCriteria(view)
                        : view.canReport) &&
                      view.sources.some(
                        (source) => source.id === sourceId && source.projectId === view.projectId,
                      )
                ) ? (
                  <Button
                    disabled={unavailable}
                    onClick={() => {
                      const latest =
                        "line" in selection && current
                          ? { ...selection, line: current }
                          : selection;
                      review({ token: view.token, selection: latest });
                      save.reset();
                    }}
                  >
                    Eingaben mit neuem Stand prüfen
                  </Button>
                ) : (
                  <p>Diese Entscheidung ist nicht mehr verfügbar.</p>
                )}
                <Button onClick={cancel}>Entwurf schliessen</Button>
              </div>
            </div>
          ) : null}
          {unavailable ? (
            <p role="alert">
              Keine Verbindung. <Button onClick={() => void refresh()}>Erneut laden</Button>
            </p>
          ) : null}
          {message ? <p role="alert">{message}</p> : null}
          {save.isError ? (
            <p role="alert">
              {problemOf(save.error)?.message ??
                "Speichern fehlgeschlagen. Bitte erneut versuchen."}
            </p>
          ) : null}
          <DraftStatus dirty={dirty} saving={save.isPending} />
        </form>
      </Dialog>
      <UnsavedChangesGuard
        dirty={dirty}
        formSaving={save.isPending}
        onDiscard={close}
        controllerDraft={{
          fields: 0,
          devices: 0,
          formDirty: dirty,
          saving: save.isPending,
          discardRequested: ask,
          onDismiss: () => discard(false),
        }}
      />
    </>
  );
}
