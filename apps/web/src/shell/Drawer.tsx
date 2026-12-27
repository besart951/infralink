import type { ReactNode, RefObject } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../design-system/index.ts";

/** Desktop-Spalten behalten ihren Zustand unabhängig von den temporären Schubladen. */
export function usePanel(query: string) {
  const ref = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [media] = useState(() => window.matchMedia(query));
  const [compact, setCompact] = useState(media.matches);
  const [expanded, setExpanded] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const close = useCallback(() => setDrawerOpen(false), []);
  useEffect(() => {
    function resize() {
      if (ref.current?.contains(document.activeElement)) {
        trigger.current?.focus();
      }
      setCompact(media.matches);
      close();
    }
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [media, close]);
  // Der Auslöser der Desktop-Spalte ist nur im eingeklappten Zustand sichtbar.
  // Beim ersten Laden und nach Grössenänderungen keinen Fokus aus der Seite ziehen.
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current) {
      return;
    }
    moveFocus.current = false;
    if (expanded) {
      ref.current?.querySelector<HTMLButtonElement>(".app-drawer-close")?.focus();
    } else {
      trigger.current?.focus();
    }
  }, [expanded]);
  const toggle = () => {
    if (compact) {
      setDrawerOpen((value) => !value);
    } else {
      moveFocus.current = true;
      setExpanded((value) => !value);
    }
  };
  const open = compact ? drawerOpen : expanded;
  return {
    trigger,
    compact,
    open,
    toggle,
    drawer: { ref, visible: open, open: drawerOpen, onClose: close, onCollapse: toggle, trigger },
    onNavigate: () => {
      if (drawerOpen) {
        close();
        trigger.current?.focus();
      }
    },
  };
}

type DrawerProps = {
  readonly ref: RefObject<HTMLElement | null>;
  readonly visible: boolean;
  readonly id: string;
  readonly className: string;
  readonly label: string;
  readonly element: "nav" | "aside";
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCollapse: () => void;
  /** Auslöser, an den der Fokus beim Schliessen zurückgeht. */
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly children: ReactNode;
};

/**
 * Seitenleiste, die unter dem Breakpoint zur Schublade wird (Modern Web Guidance «navigation-drawer», Variante
 * «drawer that also acts as a sidebar»): offen holt sie den Fokus, Esc und ein Klick daneben schliessen, der Fokus
 * geht zurück zum Auslöser. Über dem Breakpoint klappt die seitliche Taste die eigene Spalte ein.
 */
export function Drawer({
  ref,
  id,
  className,
  label,
  element,
  visible,
  open,
  onClose,
  onCollapse,
  trigger,
  children,
}: DrawerProps) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const drawer = ref.current;
    drawer?.querySelector<HTMLElement>("button, input, a[href], [tabindex='0']")?.focus();
    function close() {
      onClose();
      trigger.current?.focus();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
      }
    }
    function onPointer(event: PointerEvent) {
      const path = event.composedPath();
      const inside = drawer !== null && path.includes(drawer);
      const onTrigger = trigger.current !== null && path.includes(trigger.current);
      if (!inside && !onTrigger) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, onClose, trigger, ref]);

  const Element = element;
  return (
    <Element hidden={!visible} id={id} ref={ref} className={className} aria-label={label}>
      <IconButton
        className="app-drawer-close"
        icon={open ? "close" : "collapse"}
        label={open ? `${label} schliessen` : `${label} einklappen`}
        onClick={() => {
          if (open) {
            onClose();
            trigger.current?.focus();
            return;
          }
          onCollapse();
        }}
      />
      {children}
    </Element>
  );
}
