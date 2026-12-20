import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Toast } from "../design-system/index.ts";

type Tone = "info" | "ok" | "bad";
type Message = { readonly id: number; readonly text: string; readonly tone: Tone };
/** Über die Rückgabe kann der auslösende Entwurf eine überholte Meldung schliessen. */
type Notify = (text: string, tone?: Tone) => () => void;

const ToastContext = createContext<Notify | undefined>(undefined);

const AUTO_DISMISS_MS = 8000;

/** Meldung anzeigen, z. B. «Feldgerät «R03Vtl14» mit 5 BACnet-Objekten erstellt» (Design System). */
export function useNotify(): Notify {
  const notify = useContext(ToastContext);
  if (notify === undefined) {
    throw new Error("useNotify() braucht <Toaster>");
  }
  return notify;
}

type AriaNotifyDocument = Document & { ariaNotify?: (text: string) => void };

/**
 * Meldungsregion nach Modern Web Guidance «persistent-toast-notifications»: eine benannte Region als
 * `popover="manual"` unten rechts, Ansage über `ariaNotify()` oder eine stets vorhandene Live-Region.
 * Fehler bleiben, bis sie geschlossen werden; andere gehen nach 8 s, ausser Fokus oder Zeiger liegen darin.
 * Schliesst jemand eine fokussierte Meldung, geht der Fokus zur nächsten oder an den Ort davor zurück.
 */
export function Toaster({ children }: { readonly children?: ReactNode }) {
  const [messages, setMessages] = useState<ReadonlyArray<Message>>([]);
  const [announcement, setAnnouncement] = useState("");
  const region = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const timers = useRef(new Set<ReturnType<typeof setInterval>>());
  const focusBefore = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const active = timers.current;
    return () => {
      for (const timer of active) {
        clearInterval(timer);
      }
    };
  }, []);

  const dismiss = useCallback((id: number) => {
    const element = region.current;
    const focused =
      element?.querySelector(`[data-toast="${id}"]`)?.contains(document.activeElement) === true;
    if (focused) {
      const next = [...(element?.querySelectorAll<HTMLElement>("[data-toast] button") ?? [])].find(
        (button) => button.closest(`[data-toast="${id}"]`) === null,
      );
      (next ?? focusBefore.current)?.focus();
    }
    setMessages((current) => current.filter((message) => message.id !== id));
  }, []);

  const notify = useCallback<Notify>(
    (text, tone = "info") => {
      const id = nextId.current;
      nextId.current += 1;
      const focused = document.querySelector<HTMLElement>(":focus");
      if (focused !== null && region.current?.contains(focused) !== true) {
        focusBefore.current = focused;
      }
      setMessages((current) => [...current, { id, text, tone }]);
      const doc: AriaNotifyDocument = document;
      if (typeof doc.ariaNotify === "function") {
        doc.ariaNotify(text);
      } else {
        setAnnouncement("");
        queueMicrotask(() => setAnnouncement(text));
      }
      if (tone !== "bad") {
        const timer = setInterval(() => {
          if (region.current?.matches(":focus-within, :hover") !== true) {
            clearInterval(timer);
            timers.current.delete(timer);
            dismiss(id);
          }
        }, AUTO_DISMISS_MS);
        timers.current.add(timer);
      }
      return () => dismiss(id);
    },
    [dismiss],
  );

  useEffect(() => {
    const element = region.current;
    if (element === null || typeof element.showPopover !== "function") {
      return;
    }
    const open = element.matches(":popover-open");
    if (messages.length > 0 && !open) {
      element.showPopover();
    } else if (messages.length === 0 && open) {
      element.hidePopover();
    }
  }, [messages.length]);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div ref={region} className="il-toasts" role="region" aria-label="Meldungen" popover="manual">
        {messages.map((message) => (
          <div key={message.id} data-toast={message.id}>
            <Toast tone={message.tone} onClose={() => dismiss(message.id)}>
              {message.text}
            </Toast>
          </div>
        ))}
      </div>
      <div className="il-visually-hidden" aria-live="polite">
        {announcement}
      </div>
    </ToastContext.Provider>
  );
}
