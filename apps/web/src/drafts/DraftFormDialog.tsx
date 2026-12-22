import type { ReactNode } from "react";
import { useId, useLayoutEffect, useState } from "react";
import { Button, Dialog, DraftStatus } from "../design-system/index.ts";

export type FormState = { readonly dirty: boolean; readonly saving: boolean } | undefined;

/** FA-554: Das Formular bleibt unter der Rückfrage montiert. Die Seite schützt den
 * gemeinsamen Seitenwechsel über den gemeldeten Entwurfsstand. */
export function DraftFormDialog({
  title,
  wide = false,
  dirty,
  saving,
  onStateChange,
  onClose,
  submit,
  children,
}: {
  readonly title: string;
  readonly wide?: boolean;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly onStateChange?: ((state: FormState) => void) | undefined;
  readonly onClose: () => void;
  readonly submit: ReactNode;
  readonly children: ReactNode;
}) {
  const [confirm, setConfirm] = useState(false);
  const explanation = useId();
  useLayoutEffect(() => {
    onStateChange?.({ dirty, saving });
    return () => onStateChange?.(undefined);
  }, [onStateChange, dirty, saving]);

  function requestClose() {
    if (saving) {
      return;
    }
    if (dirty) {
      setConfirm(true);
    } else {
      onClose();
    }
  }
  return (
    <>
      <Dialog
        open
        title={title}
        wide={wide}
        onRequestClose={requestClose}
        footer={
          <>
            <Button disabled={saving} onClick={requestClose}>
              {submit ? "Abbrechen" : "Schliessen"}
            </Button>
            {submit}
          </>
        }
      >
        {children}
        {submit ? <DraftStatus dirty={dirty} saving={saving} /> : null}
      </Dialog>
      <Dialog
        open={confirm}
        title="Eingaben verwerfen?"
        onClose={() => setConfirm(false)}
        footer={
          <>
            <Button variant="danger" disabled={saving} onClick={onClose}>
              Eingaben verwerfen
            </Button>
            <Button
              variant="primary"
              aria-describedby={explanation}
              data-autofocus
              onClick={() => setConfirm(false)}
            >
              Weiter bearbeiten
            </Button>
          </>
        }
      >
        <p id={explanation}>Nur die Eingaben in diesem Dialog gehen verloren.</p>
      </Dialog>
    </>
  );
}
