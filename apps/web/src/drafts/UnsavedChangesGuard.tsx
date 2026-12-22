import { useBlocker } from "@tanstack/react-router";
import { Button, Dialog } from "../design-system/index.ts";

/**
 * Fragt beim Verlassen einer Ansicht mit ungespeicherten Änderungen nach (#35). Innerhalb der App mit einem
 * Dialog, beim Schliessen oder Neuladen des Tabs über die Rückfrage des Browsers. «Verwerfen» leert den Entwurf,
 * damit er nicht in die nächste Ansicht mitgeht.
 */
export function UnsavedChangesGuard({
  dirty,
  formSaving = false,
  allowSamePathNavigation = false,
  onDiscard,
  controllerDraft,
}: {
  readonly dirty: boolean;
  readonly formSaving?: boolean;
  /** Nur für Ansichten, deren Entwurf bei identischem Pfad bestehen bleibt. */
  readonly allowSamePathNavigation?: boolean;
  readonly onDiscard: () => void;
  readonly controllerDraft?: {
    readonly formDirty?: boolean;
    readonly fields: number;
    readonly devices: number;
    readonly saving: boolean;
    readonly discardRequested: boolean;
    readonly onDismiss: () => void;
  };
}) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && (!allowSamePathNavigation || current.pathname !== next.pathname),
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });
  const leaving = blocker.status === "blocked";
  const open = leaving || controllerDraft?.discardRequested === true;
  const cancel = () => {
    controllerDraft?.onDismiss();
    blocker.reset?.();
  };
  const saving = formSaving || controllerDraft?.saving === true;
  return (
    <Dialog
      open={open}
      title={leaving ? "Ungespeicherte Änderungen" : "Alle Änderungen verwerfen?"}
      onClose={cancel}
      footer={
        <>
          <Button
            variant={dirty ? "danger" : "primary"}
            disabled={saving}
            onClick={(event) => {
              if (!leaving) {
                event.currentTarget.closest("dialog")?.close();
              }
              if (dirty) {
                onDiscard();
              }
              blocker.proceed?.();
            }}
          >
            {!dirty
              ? "Weiter"
              : controllerDraft
                ? "Alle Änderungen verwerfen"
                : "Änderungen verwerfen"}
          </Button>
          <Button variant="primary" data-autofocus onClick={cancel}>
            {dirty ? "Weiter bearbeiten" : "Hier bleiben"}
          </Button>
        </>
      }
    >
      {saving ? (
        <p>Speichern läuft. Bitte warten Sie, bis der Vorgang abgeschlossen ist.</p>
      ) : !dirty ? (
        <p>Keine ungespeicherten Änderungen mehr.</p>
      ) : controllerDraft?.formDirty ? (
        <p>
          Beim Verlassen gehen die Eingaben im Dialog
          {controllerDraft.fields > 0
            ? " und alle ungespeicherten Änderungen der Objektliste"
            : ""}{" "}
          verloren.
        </p>
      ) : controllerDraft ? (
        <p>
          {controllerDraft.fields === 1
            ? "Ein geändertes Feld"
            : controllerDraft.fields + " geänderte Felder"}{" "}
          {controllerDraft.devices === 1
            ? "an einem Feldgerät"
            : "an " + controllerDraft.devices + " Feldgeräten"}
          . Das Verwerfen betrifft auch ausgeblendete Änderungen auf anderen Seiten und lässt sich
          nicht rückgängig machen.
        </p>
      ) : (
        <p>
          Sie haben Änderungen, die noch nicht gespeichert sind. Beim Verlassen gehen sie verloren.
        </p>
      )}
    </Dialog>
  );
}
