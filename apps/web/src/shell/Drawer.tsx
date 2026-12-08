import type { ReactNode, RefObject } from "react";
import { useEffect, useRef } from "react";
import { IconButton } from "../design-system/index.ts";

type DrawerProps = {
  readonly id: string;
  readonly className: string;
  readonly label: string;
  readonly element: "nav" | "aside";
  readonly open: boolean;
  readonly onClose: () => void;
  /** Auslöser, an den der Fokus beim Schliessen zurückgeht. */
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly children: ReactNode;
};

/**
 * Seitenleiste, die unter dem Breakpoint zur Schublade wird (Modern Web Guidance «navigation-drawer», Variante
 * «drawer that also acts as a sidebar»): offen holt sie den Fokus, Esc und ein Klick daneben schliessen, der Fokus
 * geht zurück zum Auslöser. Über dem Breakpoint ist sie eine normale Spalte und der Schliessen-Knopf verborgen.
 */
export function Drawer({
  id,
  className,
  label,
  element,
  open,
  onClose,
  trigger,
  children,
}: DrawerProps) {
  const ref = useRef<HTMLElement>(null);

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
  }, [open, onClose, trigger]);

  const Element = element;
  return (
    <Element id={id} ref={ref} className={className} aria-label={label}>
      <IconButton
        className="app-drawer-close"
        icon="close"
        label={`${label} schliessen`}
        onClick={() => {
          onClose();
          trigger.current?.focus();
        }}
      />
      {children}
    </Element>
  );
}
