import { useCallback, useMemo, useState } from "react";

type RowChanges<F extends string> = ReadonlyMap<F, string>;

export type ListDraft<F extends string> = {
  /** Wert im Entwurf, sonst der gespeicherte. */
  value: (id: string, row: Readonly<Record<F, string>>, field: F) => string;
  set: (id: string, row: Readonly<Record<F, string>>, field: F, value: string) => void;
  isDirty: (id: string, field: F) => boolean;
  /** Geänderte Zeilen mit nur den geänderten Feldern, für «Alle speichern». */
  changes: ReadonlyMap<string, RowChanges<F>>;
  dirtyCount: number;
  discard: () => void;
  /** Gespeicherte Zeilen aus dem Entwurf nehmen; fehlgeschlagene bleiben markiert. */
  settle: (savedIds: ReadonlyArray<string>) => void;
};

/**
 * Entwurfsstand einer Liste (FA-554), getrennt vom Query-Cache (AGENTS.md): Änderungen bleiben lokal, bis
 * «Alle speichern» sie sendet. Ein Feld, das wieder den gespeicherten Wert hat, gilt nicht mehr als geändert.
 */
export function useListDraft<F extends string>(): ListDraft<F> {
  const [changes, setChanges] = useState<ReadonlyMap<string, RowChanges<F>>>(new Map());

  const value = useCallback(
    (id: string, row: Readonly<Record<F, string>>, field: F): string =>
      changes.get(id)?.get(field) ?? row[field],
    [changes],
  );

  const set = useCallback(
    (id: string, row: Readonly<Record<F, string>>, field: F, next: string) => {
      setChanges((current) => {
        const updated = new Map(current);
        const rowChanges = new Map(current.get(id));
        if (next === row[field]) {
          rowChanges.delete(field);
        } else {
          rowChanges.set(field, next);
        }
        if (rowChanges.size === 0) {
          updated.delete(id);
        } else {
          updated.set(id, rowChanges);
        }
        return updated;
      });
    },
    [],
  );

  const isDirty = useCallback(
    (id: string, field: F) => changes.get(id)?.has(field) === true,
    [changes],
  );

  const discard = useCallback(() => setChanges(new Map()), []);

  const settle = useCallback((savedIds: ReadonlyArray<string>) => {
    setChanges((current) => {
      const updated = new Map(current);
      for (const id of savedIds) {
        updated.delete(id);
      }
      return updated;
    });
  }, []);

  const dirtyCount = useMemo(
    () => [...changes.values()].reduce((sum, row) => sum + row.size, 0),
    [changes],
  );

  return { value, set, isDirty, changes, dirtyCount, discard, settle };
}
