import { act, renderHook } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";
import { useListDraft } from "./use-list-draft.ts";

const row = { name: "Ingenieure AG", version: 1 };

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
      result.current.set("c2", { name: "Plan GmbH", version: 4 }, "name", "B");
    });
    act(() => result.current.settle(["c1"]));
    expect([...result.current.changes.keys()]).toEqual(["c2"]);
    act(() => result.current.discard());
    expect(result.current.dirtyCount).toBe(0);
  });

  test("ein neu geladener Serverstand hebt die Basisversion nicht an (kein stilles Überschreiben, FA-708)", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => result.current.set("c1", row, "name", "Mein Name"));
    // Jemand anderes hat gespeichert; die Liste kommt mit Version 2 zurück, der Entwurf bleibt auf 1.
    act(() =>
      result.current.set("c1", { name: "Fremder Name", version: 2 }, "name", "Mein Name 2"),
    );
    expect(result.current.changes.get("c1")?.baseVersion).toBe(1);
    act(() => result.current.rebase("c1", 2));
    expect(result.current.changes.get("c1")?.baseVersion).toBe(2);
    act(() => result.current.discardRow("c1"));
    expect(result.current.dirtyCount).toBe(0);
  });
  test("während des Speicherns weiter getippte Werte bleiben im Entwurf", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => result.current.set("c1", row, "name", "A"));
    const sent = new Map([["c1", new Map([["name" as const, "A"]])]]);
    act(() => result.current.set("c1", row, "name", "AB"));
    act(() => result.current.settle(["c1"], sent));
    expect(result.current.value("c1", row, "name")).toBe("AB");
    act(() => result.current.settle(["c1"], new Map([["c1", new Map([["name" as const, "AB"]])]])));
    expect(result.current.changes.size).toBe(0);
  });
  test("Konflikt, wenn jemand das Feld im Entwurf speichert; wählen löst ihn (FA-708, T-15)", () => {
    const { result } = renderHook(() => useListDraft<"name">());
    act(() => result.current.set("c1", row, "name", "Meins"));
    const theirs = { name: "Neu von A", version: 2 };
    expect(result.current.isConflict("c1", row, "name")).toBe(false);
    expect(result.current.isConflict("c1", theirs, "name")).toBe(true);
    act(() => result.current.keepMine("c1", theirs, "name"));
    expect(result.current.isConflict("c1", theirs, "name")).toBe(false);
    expect(result.current.value("c1", theirs, "name")).toBe("Meins");
    expect(result.current.changes.get("c1")?.baseVersion).toBe(2);
    act(() => result.current.takeTheirs("c1", "name"));
    expect(result.current.changes.size).toBe(0);
  });
});
