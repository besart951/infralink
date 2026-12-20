import { err, isOneOf, ok } from "@infralink/domain";
import type { Result } from "@infralink/domain";
import { OBJECT_COLUMNS } from "../../design-system/index.ts";
import type { ObjectColumn } from "../../design-system/index.ts";
import { parseControllerSearch } from "./controller-search.ts";
import type { ControllerSearch } from "./controller-search.ts";

export const IDENTITY_COLUMN = "BACnet Object Name";
export type ObjectView = {
  readonly columns: ReadonlyArray<ObjectColumn>;
  readonly search: ControllerSearch;
};
export type NamedView = ObjectView & { readonly name: string };

export function viewKey(tenantId: string, userId: string, controllerId: string) {
  return "infralink.object-views.v1." + JSON.stringify([tenantId, userId, controllerId]);
}
function record(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseView(value: unknown): NamedView | undefined {
  if (!record(value) || !("name" in value) || !("columns" in value) || !("search" in value)) {
    return undefined;
  }
  const { name, columns, search } = value;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 60 ||
    !record(search) ||
    !Array.isArray(columns)
  ) {
    return undefined;
  }
  const visible = columns.filter(
    (item: unknown): item is ObjectColumn =>
      typeof item === "string" && isOneOf(OBJECT_COLUMNS, item),
  );
  if (
    visible.length !== columns.length ||
    new Set(visible).size !== visible.length ||
    !visible.includes(IDENTITY_COLUMN)
  ) {
    return undefined;
  }
  // Beschädigte Filter nie still erweitern. Nur die erlaubten URL-Parameter weitergeben.
  const clean = parseControllerSearch(search);
  if (Object.keys(clean).length !== Object.keys(search).length) {
    return undefined;
  }
  return { name: name.trim(), columns: visible, search: clean };
}
export function readViews(key: string): ReadonlyArray<NamedView> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(data)) {
      return [];
    }
    const views = new Map<string, NamedView>();
    for (const entry of data) {
      const view = parseView(entry);
      if (view) {
        views.set(view.name, view);
      }
    }
    return [...views.values()];
  } catch {
    return [];
  }
}
export function writeViews(
  key: string,
  previous: ReadonlyArray<NamedView>,
  next: ReadonlyArray<NamedView>,
): Result<void, string> {
  try {
    if (JSON.stringify(readViews(key)) !== JSON.stringify(previous)) {
      return err("Die Ansichten wurden in einem anderen Tab geändert. Bitte erneut öffnen.");
    }
    if (next.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(next));
    }
    return ok(undefined);
  } catch {
    return err("Ansichten können in diesem Browser nicht gespeichert werden.");
  }
}
