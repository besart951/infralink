import { act, renderHook } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";
import { useListDraft } from "./use-list-draft.ts";

const row = { name: "Ingenieure AG" };

describe("Entwurfsstand einer Liste (FA-554, #35)", () => {
  test("Änderung wird markiert, Original bleibt im Query-Cache unberührt", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => result.current.set("c1", row, "name", "Ingenieure AG Zürich"));
    expect(result.current.value("c1", row, "name")).toBe("Ingenieure AG Zürich");
    expect(result.current.isDirty("c1", "name")).toBe(true);
    expect(result.current.dirtyCount).toBe(1);
    expect(row.name).toBe("Ingenieure AG");
  });

  test("zurück auf den gespeicherten Wert gilt nicht mehr als Änderung", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => result.current.set("c1", row, "name", "X"));
    act(() => result.current.set("c1", row, "name", "Ingenieure AG"));
    expect(result.current.isDirty("c1", "name")).toBe(false);
    expect(result.current.changes.size).toBe(0);
  });

  test("nach «Alle speichern» bleiben nur fehlgeschlagene Zeilen im Entwurf", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => {
      result.current.set("c1", row, "name", "A");
      result.current.set("c2", { name: "Plan GmbH" }, "name", "B");
    });
    act(() => result.current.settle(["c1"]));
    expect([...result.current.changes.keys()]).toEqual(["c2"]);
    act(() => result.current.discard());
    expect(result.current.dirtyCount).toBe(0);
  });
});
