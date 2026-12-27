import type { ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { Icon } from "./Icon.tsx";
import { IconButton } from "./actions.tsx";
import { cx } from "./cx.ts";

export type DialogProps = {
  open: boolean;
  title: string;
  wide?: boolean;
  /** Nicht modal im Seitenfluss (Vorschau), sonst modal über der Seite. */
  inline?: boolean;
  /** Bei Formularen vor dem Schliessen über Escape oder das Kreuz rückfragen. */
  onRequestClose?: () => void;
  onClose?: () => void;
  footer?: ReactNode;
  children?: ReactNode;
};

/**
 * InfraLink Design System: Dialog auf Basis von `<dialog>` (Modern Web Guidance «dialog»): `showModal()` macht die
 * Seite inert, hält den Fokus und schliesst mit Esc; den Fokus gibt der Browser an den Auslöser zurück.
 */
export function Dialog({
  open,
  title,
  wide,
  inline,
  onRequestClose,
  onClose,
  footer,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    if (open && !dialog.open) {
      trigger.current = document.querySelector<HTMLElement>(":focus");
      if (inline === true) {
        dialog.show();
      } else {
        dialog.showModal();
      }
      // Reacts autoFocus wirkt beim Einhängen, nicht beim Öffnen; `data-autofocus` markiert das Ziel
      // (z. B. die sichere Aktion einer Rückfrage, Modern Web Guidance «dialog»).
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // Abbrechen kann den Dialog ohne natives close() aushängen. Auch nach StrictMode-Neustart.
    return () => {
      const origin = trigger.current;
      if (
        open &&
        !inline &&
        !dialog.isConnected &&
        origin?.isConnected &&
        document.activeElement === document.body
      ) {
        origin.focus();
      }
    };
  }, [open, inline]);

  return (
    <dialog
      ref={ref}
      className={cx(
        "il-dialog",
        wide === true && "il-dialog-wide",
        inline === true && "il-dialog-inline",
      )}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (onRequestClose && event.cancelable) {
          event.preventDefault();
          onRequestClose();
        }
      }}
      onClose={(event) => {
        // Wiederholtes Escape kann den Dialog trotz cancel schliessen. Erst dann
        // erneut öffnen und nachfragen, damit das Formular erreichbar bleibt.
        const element = event.currentTarget;
        if (open && onRequestClose && !element.open && element.isConnected) {
          if (inline) {
            element.show();
          } else {
            element.showModal();
          }
          onRequestClose();
          return;
        }
        onClose?.();
      }}
    >
      <div className="il-dialog-head">
        <h1 id={titleId} className="il-dialog-title">
          {title}
        </h1>
        <IconButton
          icon="close"
          label="Schliessen"
          onClick={onRequestClose ?? (() => ref.current?.close())}
        />
      </div>
      <div className="il-dialog-body">{children}</div>
      {footer === undefined ? null : <div className="il-dialog-foot">{footer}</div>}
    </dialog>
  );
}

export type DraftStatusProps = { saving: boolean } & ({ fields: number } | { dirty: boolean });

/** FA-554: Der Hinweis belegt bereits vor der ersten Eingabe Platz. */
export function DraftStatus(props: DraftStatusProps) {
  const dirty = "fields" in props ? props.fields > 0 : props.dirty;
  let label = "Keine offenen Änderungen";
  if (props.saving) {
    label = "Speichern läuft …";
  } else if (dirty) {
    label =
      "fields" in props
        ? props.fields === 1
          ? "1 Feld ungespeichert"
          : props.fields.toLocaleString("de-CH") + " Felder ungespeichert"
        : "Ungespeichert";
  }
  return (
    <div className="il-draft-status" role="status" aria-atomic="true" data-dirty={dirty}>
      <Icon name="warning" />
      <span>
        <strong>{label}</strong>
        {" · Entwürfe bleiben nur in diesem Tab bis zum Neuladen oder Sitzungsende."}
      </span>
    </div>
  );
}

export type ToastProps = {
  tone?: "info" | "ok" | "bad";
  onClose?: () => void;
  children?: ReactNode;
};

/**
 * InfraLink Design System: Toast. Eine Meldung in der Meldungsregion der App; angesagt wird sie dort einmal über
 * eine Live-Region, nicht über das Element selbst (Modern Web Guidance «persistent-toast-notifications»).
 */
export function Toast({ tone, onClose, children }: ToastProps) {
  return (
    <div className={cx("il-toast", tone !== undefined && tone !== "info" && `il-toast-${tone}`)}>
      <span className="il-toast-dot" aria-hidden="true" />
      <span className="il-toast-text">{children}</span>
      {onClose === undefined ? null : (
        <IconButton icon="close" label="Meldung schliessen" size="sm" onClick={onClose} />
      )}
    </div>
  );
}
