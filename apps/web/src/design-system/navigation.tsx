import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef } from "react";
import { cx } from "./cx.ts";
import { Icon } from "./Icon.tsx";

type TreeNodeKind = "building" | "cabinet" | "sps" | "system";

export type TreeNodeProps = {
  kind: TreeNodeKind;
  code?: string;
  name: string;
  count?: string;
  open?: boolean;
  selected?: boolean;
  onClick?: () => void;
  /**
   * Nur auf- und zuklappen, ohne den Eintrag zu aktivieren: Chevron und Pfeiltasten rufen dies, Klick und Enter
   * `onClick` (WAI-ARIA Tree View). Ohne `onToggle` klappt `onClick` auch auf.
   */
  onToggle?: () => void;
};

function levelOf(kind: TreeNodeKind): number {
  switch (kind) {
    case "building":
      return 0;
    case "cabinet":
      return 1;
    case "sps":
      return 2;
    case "system":
      return 3;
    default:
      return kind satisfies never;
  }
}

/**
 * InfraLink Design System: TreeNode. Ein Eintrag im Baum (`role="treeitem"`); nur innerhalb von `Tree`. Klick und
 * Enter wählen bzw. klappen auf, die Pfeiltasten steuert `Tree`.
 */
export function TreeNode({
  kind,
  code,
  name,
  count,
  open,
  selected,
  onClick,
  onToggle,
}: TreeNodeProps) {
  const level = levelOf(kind);
  const leaf = kind === "system";
  const ref = useRef<HTMLDivElement>(null);
  // Details werden nach dem Baum geladen. Den Direkteinstieg sichtbar halten, ohne die Suche zu stören.
  useEffect(() => {
    const item = ref.current;
    const tree = item?.closest<HTMLElement>('[role="tree"]');
    if (!selected || !item || !tree || tree.contains(document.activeElement)) {
      return;
    }
    setTabStop(tree, item);
    const box = tree.getBoundingClientRect(),
      row = item.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom) {
      item.scrollIntoView({ block: "center" });
    }
  }, [selected]);
  return (
    <div
      ref={ref}
      role="treeitem"
      tabIndex={-1}
      aria-level={level + 1}
      aria-expanded={leaf ? undefined : open === true}
      aria-selected={selected === true}
      className={cx("il-tree-node", `il-tree-l${level}`)}
      onClick={onClick}
    >
      {leaf ? null : onToggle === undefined ? (
        <Icon name="chevron" className="il-tree-chev" />
      ) : (
        <span
          className="il-tree-chev"
          data-tree-toggle=""
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <Icon name="chevron" />
        </span>
      )}
      <Icon name={leaf ? "folder" : kind} className={`il-icon-${kind}`} />
      {code === undefined ? null : <span className="il-tree-code">{code}</span>}
      <span className="il-tree-name">{name}</span>
      {count === undefined ? null : <span className="il-tree-count">{count}</span>}
    </div>
  );
}

export type TreeProps = { label: string; children?: ReactNode };

function items(tree: HTMLElement): Array<HTMLElement> {
  return [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')];
}

/** Auf- und zuklappen über das Chevron, wenn der Eintrag eines hat, sonst über den Eintrag selbst. */
function toggle(item: HTMLElement): void {
  const chevron = item.querySelector<HTMLElement>("[data-tree-toggle]");
  (chevron ?? item).click();
}

function focusItem(tree: HTMLElement, target: HTMLElement | undefined): void {
  if (target === undefined) {
    return;
  }
  setTabStop(tree, target);
  target.focus();
}

function setTabStop(tree: HTMLElement, target: HTMLElement) {
  for (const item of items(tree)) {
    item.tabIndex = item === target ? 0 : -1;
  }
}

/**
 * InfraLink Design System: Tree (Ergänzung zu TreeNode). Baum nach WAI-ARIA mit einem Tab-Stopp: Pfeil auf/ab
 * wechseln den Eintrag, rechts klappt auf, links klappt zu oder springt zur übergeordneten Ebene, Pos1/Ende.
 * Enter löst beim Drücken aus, die Leertaste beim Loslassen wie bei <button> (Modern Web Guidance, WCAG 2.1.1).
 */
export function Tree({ label, children }: TreeProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Nach jeder Änderung der Einträge genau einen Tab-Stopp setzen (der ausgewählte oder der erste).
  useEffect(() => {
    const tree = ref.current;
    if (tree === null) {
      return;
    }
    const all = items(tree);
    if (all.some((item) => item.tabIndex === 0)) {
      return;
    }
    const start = all.find((item) => item.getAttribute("aria-selected") === "true") ?? all[0];
    if (start !== undefined) {
      start.tabIndex = 0;
    }
  }, [children]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tree = ref.current;
    if (tree === null) {
      return;
    }
    const all = items(tree);
    const index = all.findIndex((item) => Object.is(item, event.target));
    const current = all[index];
    if (current === undefined) {
      return;
    }
    const level = Number(current.getAttribute("aria-level"));
    const expanded = current.getAttribute("aria-expanded");
    switch (event.key) {
      case "ArrowDown":
        focusItem(tree, all[index + 1]);
        break;
      case "ArrowUp":
        focusItem(tree, all[index - 1]);
        break;
      case "Home":
        focusItem(tree, all[0]);
        break;
      case "End":
        focusItem(tree, all.at(-1));
        break;
      case "ArrowRight":
        if (expanded === "false") {
          toggle(current);
        } else if (expanded === "true") {
          const child = all[index + 1];
          // Nur zum ersten Kind; ein aufgeklappter Knoten ohne Kinder bleibt stehen.
          if (child !== undefined && Number(child.getAttribute("aria-level")) > level) {
            focusItem(tree, child);
          }
        }
        break;
      case "ArrowLeft":
        if (expanded === "true") {
          toggle(current);
        } else {
          const parent = all
            .slice(0, index)
            .findLast((item) => Number(item.getAttribute("aria-level")) < level);
          focusItem(tree, parent);
        }
        break;
      case "Enter":
        current.click();
        break;
      case " ":
        // Leertaste löst wie bei <button> erst beim Loslassen aus; hier nur das Scrollen verhindern.
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  function onKeyUp(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== " ") {
      return;
    }
    const target = event.target;
    const item =
      ref.current === null
        ? undefined
        : items(ref.current).find((entry) => Object.is(entry, target));
    item?.click();
  }

  return (
    // Der Baum selbst ist nicht fokussierbar; Tab landet auf genau einem Eintrag (roving tabindex).
    <div
      ref={ref}
      role="tree"
      aria-label={label}
      className="il-tree"
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      {children}
    </div>
  );
}

export type BreadcrumbProps = {
  items: ReadonlyArray<{ label: string; kind?: "code" | "sps" | "system" | "current" }>;
};

/** InfraLink Design System: Breadcrumb. */
export function Breadcrumb({ items: crumbs }: BreadcrumbProps) {
  return (
    <nav aria-label="Pfad">
      <ol className="il-crumbs">
        {crumbs.map((item, index) => (
          <li
            // Pfadteile wiederholen sich nicht an derselben Stelle; Index plus Text ist stabil.
            key={`${index}-${item.label}`}
            className={item.kind === undefined ? undefined : `il-crumb-${item.kind}`}
            aria-current={item.kind === "current" ? "location" : undefined}
          >
            {item.label}
          </li>
        ))}
      </ol>
    </nav>
  );
}
