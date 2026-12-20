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

  test("FA-708, #179: Rückkehr zum alten Text während des PUT bleibt als neuer Entwurf erhalten", () => {
    const { result } = renderHook(() => useListDraft<"name">({ history: true }));
    act(() => result.current.set("c1", row, "name", "Zürich"));
    act(() => result.current.set("c2", row, "name", "Bern"));
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", row.name));
    act(() => result.current.set("c2", row, "name", row.name));
    expect(result.current.dirtyCount).toBe(2);
    act(() => result.current.settle(["c1"]));
    const saved = { name: "Zürich", version: 2 };
    expect(result.current.dirtyCount).toBe(1);
    expect(result.current.value("c1", saved, "name")).toBe(row.name);
    expect(result.current.isConflict("c1", saved, "name")).toBe(false);
    expect(result.current.isDirty("c2", "name")).toBe(false);
  });

  test("FA-708, #179: eigenes Live-Ereignis vor der Antwort erzeugt keinen Scheinkonflikt", () => {
    const { result } = renderHook(() => useListDraft<"name">({ history: true }));
    const incoming = { name: "Zürich", version: 2 };
    act(() => result.current.set("c1", row, "name", incoming.name));
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", "Bern"));
    expect(result.current.isConflict("c1", incoming, "name")).toBe(false);
    act(() => result.current.set("c1", incoming, "name", incoming.name));
    expect(result.current.value("c1", incoming, "name")).toBe(incoming.name);
    act(() => result.current.settle(["c1"]));
    expect(result.current.dirtyCount).toBe(0);
  });

  test("FA-708: bei abgelehntem PUT ist der konkurrierende Stand ein Konflikt", () => {
    const { result } = renderHook(() => useListDraft<"name">({ history: true }));
    act(() => result.current.set("c1", row, "name", "Zürich"));
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", "Bern"));
    act(() => result.current.settle([]));
    expect(result.current.isConflict("c1", { name: "Zürich", version: 2 }, "name")).toBe(true);
  });

  test("FA-554, #179: versandten Stand fixieren, weitere Felder und Verlauf bei Fehler behalten", () => {
    const { result } = renderHook(() => useListDraft<"name">({ history: true }));
    act(() => result.current.set("c1", row, "name", "Zürich", true));
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", "Bern", true));
    act(() => result.current.settle([]));
    expect(result.current.value("c1", row, "name")).toBe("Bern");
    act(() => result.current.undo());
    expect(result.current.value("c1", row, "name")).toBe("Zürich");
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", "Basel"));
    act(() => result.current.set("c2", row, "name", "Bern"));
    act(() => result.current.settle(["c1"]));
    expect(result.current.value("c1", row, "name")).toBe("Basel");
    expect(result.current.isDirty("c2", "name")).toBe(true);
    expect(result.current.canUndo).toBe(false);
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
    act(() => result.current.beginSave());
    act(() => result.current.set("c1", row, "name", "AB"));
    act(() => result.current.settle(["c1"]));
    expect(result.current.value("c1", row, "name")).toBe("AB");
    act(() => result.current.beginSave());
    act(() => result.current.settle(["c1"]));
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

const signal = { textFix: "Stellsignal", version: 1 };
const setup = () => renderHook(() => useListDraft<"textFix">({ history: true })).result;
describe("FA-554 #137: lokaler Verlauf", () => {
  test("FA-708: Neuer Stand von Gerät A bewahrt den Verlauf von B", () => {
    const result = setup();
    const a = "R03Vtl32/AO01";
    const b = "R03Vtl33/AO01";
    act(() => result.current.set(b, signal, "textFix", "B"));
    act(() => result.current.set(a, signal, "textFix", "A"));
    act(() => result.current.undo());
    act(() => result.current.set(a, { ...signal, version: 2 }, "textFix", "Neu"));
    expect(result.current.changes.get(a)?.baseVersion).toBe(2);
    act(() => result.current.undo());
    expect(result.current.changes.get(b)?.baseVersion).toBe(1);
    act(() => result.current.undo());
    expect(result.current.dirtyCount).toBe(0);
  });
  test("FA-708: Weitergetippte Felder übernehmen nur die Version des gespeicherten Geräts", () => {
    const result = setup();
    const a = "R03Vtl32/AO01";
    const b = "R03Vtl33/AO01";
    act(() => result.current.set(a, signal, "textFix", "A"));
    act(() => result.current.beginSave());
    act(() => result.current.set(a, signal, "textFix", "AB"));
    act(() => result.current.set(b, signal, "textFix", "B"));
    act(() => {
      result.current.settle([a]);
      result.current.rebaseRows((key) => (key === a ? 2 : undefined));
    });
    expect(result.current.changes.get(a)?.baseVersion).toBe(2);
    expect(result.current.changes.get(b)?.baseVersion).toBe(1);
    expect(result.current.value(a, signal, "textFix")).toBe("AB");
    expect(result.current.canUndo).toBe(false);
  });
  test("Einfügen ist ein Schritt, neue Änderung verwirft die Wiederholung", () => {
    const result = setup();
    act(() => result.current.set("R03Vtl32/AO01", signal, "textFix", "A"));
    act(() =>
      result.current.setMany([
        { id: "R03Vtl32/AO01", row: signal, field: "textFix", value: "B" },
        { id: "R03Vtl33/AO01", row: signal, field: "textFix", value: "C" },
      ]),
    );
    expect(result.current.dirtyCount).toBe(2);
    act(() => result.current.undo());
    expect(result.current.value("R03Vtl32/AO01", signal, "textFix")).toBe("A");
    expect(result.current.dirtyCount).toBe(1);
    act(() => result.current.redo());
    expect(result.current.dirtyCount).toBe(2);
    act(() => result.current.undo());
    act(() => result.current.set("R03Vtl33/AO01", signal, "textFix", "D"));
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.redo());
    expect(result.current.value("R03Vtl33/AO01", signal, "textFix")).toBe("D");
  });
  test("Eingaben bis zum Fokuswechsel zusammenfassen, Rückkehr zum Ausgangswert überspringen", () => {
    const result = setup();
    const type = (value: string) =>
      act(() => result.current.set("R03Vtl32/AO01", signal, "textFix", value, true));
    type("A");
    type("AB");
    type(signal.textFix);
    expect(result.current.canUndo).toBe(false);
    type("A");
    type("AB");
    act(() => result.current.endTyping());
    type("ABC");
    act(() => result.current.undo());
    expect(result.current.value("R03Vtl32/AO01", signal, "textFix")).toBe("AB");
    act(() => result.current.undo());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.dirtyCount).toBe(0);
  });
  test("FA-708: Rückgängig zeigt den neuen Serverstand, Wiederholen bewahrt die alte Basis", () => {
    const result = setup();
    const newer = { textFix: "Fremd", version: 2 };
    act(() => result.current.set("R03Vtl32/AO01", signal, "textFix", "Ich"));
    act(() => result.current.undo());
    expect(result.current.value("R03Vtl32/AO01", newer, "textFix")).toBe("Fremd");
    act(() => result.current.redo());
    expect(result.current.isConflict("R03Vtl32/AO01", newer, "textFix")).toBe(true);
    expect(result.current.changes.get("R03Vtl32/AO01")?.baseVersion).toBe(1);
    act(() => result.current.takeTheirs("R03Vtl32/AO01", "textFix"));
    expect(result.current.canUndo).toBe(false);
  });
  test("Speichern, Verwerfen und Teil-Erfolg setzen den Verlauf zurück, abgelehnte Versuche behalten ihn", () => {
    const result = setup();
    act(() => result.current.set("R03Vtl32/AO01", signal, "textFix", "A"));
    act(() => result.current.settle([]));
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.set("R03Vtl33/AO01", signal, "textFix", "B"));
    act(() => result.current.settle(["R03Vtl32/AO01"]));
    expect(result.current.canUndo).toBe(false);
    expect(result.current.dirtyCount).toBe(1);
    act(() => result.current.set("R03Vtl33/AO01", signal, "textFix", "C"));
    act(() => result.current.undo());
    act(() => result.current.discard());
    expect(result.current.canRedo).toBe(false);
    expect(result.current.dirtyCount).toBe(0);
  });
});
