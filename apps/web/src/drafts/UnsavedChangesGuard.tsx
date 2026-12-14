import { useBlocker } from "@tanstack/react-router";
import { Button, Dialog } from "../design-system/index.ts";

/**
 * Fragt beim Verlassen einer Ansicht mit ungespeicherten Änderungen nach (#35). Innerhalb der App mit einem
 * Dialog, beim Schliessen oder Neuladen des Tabs über die Rückfrage des Browsers. «Verwerfen» leert den Entwurf,
 * damit er nicht in die nächste Ansicht mitgeht.
 */
export function UnsavedChangesGuard({
  dirty,
  allowSamePathNavigation = false,
  onDiscard,
}: {
  readonly dirty: boolean;
  /** Nur für Ansichten, deren Entwurf bei identischem Pfad bestehen bleibt. */
  readonly allowSamePathNavigation?: boolean;
  readonly onDiscard: () => void;
}) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && (!allowSamePathNavigation || current.pathname !== next.pathname),
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });
  const open = blocker.status === "blocked";
  return (
    <Dialog
      open={open}
      title="Ungespeicherte Änderungen"
      onClose={() => blocker.reset?.()}
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              onDiscard();
              blocker.proceed?.();
            }}
          >
            Änderungen verwerfen
          </Button>
          <Button variant="primary" data-autofocus onClick={() => blocker.reset?.()}>
            Weiter bearbeiten
          </Button>
        </>
      }
    >
      <p>
        Sie haben Änderungen, die noch nicht gespeichert sind. Beim Verlassen gehen sie verloren.
      </p>
    </Dialog>
  );
}
