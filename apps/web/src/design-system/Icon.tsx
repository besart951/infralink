import { cx } from "./cx.ts";

/** InfraLink Design System: Icon. Linien-Icons auf 24er-Raster, `currentColor`. */
const ICON_NAMES = [
  "menu",
  "plus",
  "search",
  "chevron",
  "copy",
  "trash",
  "close",
  "spec",
  "building",
  "cabinet",
  "sps",
  "system",
  "catalog",
  "network",
  "bell",
  "help",
  "collapse",
  "undo",
  "redo",
  "external",
  "document",
  "warning",
  "settings",
  "arrow",
  "folder",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

const PATHS: Readonly<Record<IconName, string>> = {
  network:
    "M9 10l6-4M9 14l6 4M8.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM22 4.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM22 19.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z",
  bell: "M5 10a7 7 0 0 1 14 0c0 4 1.2 5.8 2 7H3c1-1.2 2-3 2-7Zm5 10a2.5 2.5 0 0 0 4 0M12 1v2",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.2c-1.5 1-2 1.3-2 2.8m0 3h.02",
  collapse: "m11 6-6 6 6 6m8-12-6 6 6 6",
  undo: "M9 5l-6 6 6 6m-6-6h12a6 6 0 0 1 0 12h-4",
  redo: "m15 5 6 6-6 6m6-6H9a6 6 0 0 0 0 12h4",
  external: "M14 3h7v7m0-7L11 13M9 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-4",
  document: "M5 3h9l5 5v13H5Zm9 0v6h5M9 13h6m-6 4h6",
  warning: "M11 4a1.2 1.2 0 0 1 2 0l9 15a1.2 1.2 0 0 1-1 2H3a1.2 1.2 0 0 1-1-2ZM12 9v5m0 3h.01",
  settings:
    "M10 2h4l1 3 3 1 3-1 2 4-2 2v3l1 2-2 3-3-1-2 2-1 2h-4l-1-2-2-2-3 1-2-3 1-2v-3L1 9l2-4 3 1 3-1Zm6 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  folder: "M3 6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z",
  menu: "M4 6h16M4 12h16M4 18h16",
  plus: "M12 4v16m8-8H4",
  search: "M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z",
  chevron: "M9 5l7 7-7 7",
  copy: "M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z",
  trash:
    "M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16",
  close: "M6 18L18 6M6 6l12 12",
  spec: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  building:
    "M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4",
  cabinet:
    "M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2",
  sps: "M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2z",
  system: "M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7c0-2-1-3-3-3H7C5 4 4 5 4 7z",
  catalog:
    "M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10",
};

export type IconProps = { name: IconName; label?: string; className?: string };

/** Ohne `label` dekorativ (aria-hidden), mit `label` ein Bild mit Namen. */
export function Icon({ name, label, className }: IconProps) {
  return (
    <svg
      className={cx("il-icon", className)}
      viewBox="0 0 24 24"
      aria-hidden={label === undefined ? true : undefined}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
