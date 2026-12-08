import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Toast } from "../design-system/index.ts";

type Tone = "info" | "ok" | "bad";
type Message = { readonly id: number; readonly text: string; readonly tone: Tone };
type Notify = (text: string, tone?: Tone) => void;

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
 * Fehler bleiben, bis sie geschlossen werden; Erfolgsmeldungen gehen nach 8 s, ausser der Fokus liegt darin.
 */
export function Toaster({ children }: { readonly children?: ReactNode }) {
  const [messages, setMessages] = useState<ReadonlyArray<Message>>([]);
  const [announcement, setAnnouncement] = useState("");
  const region = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setMessages((current) => current.filter((message) => message.id !== id));
  }, []);

  const notify = useCallback<Notify>(
    (text, tone = "info") => {
      const id = nextId.current;
      nextId.current += 1;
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
          if (region.current?.matches(":focus-within") !== true) {
            clearInterval(timer);
            dismiss(id);
          }
        }, AUTO_DISMISS_MS);
      }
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

  const value = useMemo(() => notify, [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div ref={region} className="il-toasts" role="region" aria-label="Meldungen" popover="manual">
        {messages.map((message) => (
          <Toast key={message.id} tone={message.tone} onClose={() => dismiss(message.id)}>
            {message.text}
          </Toast>
        ))}
      </div>
      <div className="il-visually-hidden" aria-live="polite">
        {announcement}
      </div>
    </ToastContext.Provider>
  );
}
