import { useCallback, useMemo, useState } from "react";

/** Entwurf einer Zeile: geänderte Felder und die Version, auf der die Änderung beruht (FA-708). */
type RowDraft<F extends string> = {
  readonly baseVersion: number;
  readonly fields: ReadonlyMap<F, string>;
  /** Gespeicherter Wert beim ersten Ändern eines Felds; weicht der Server davon ab, ist es ein Konflikt (FA-708). */
  readonly base: ReadonlyMap<F, string>;
};

type Row<F extends string> = Readonly<Record<F, string>> & { readonly version: number };

export type DraftEdit<F extends string> = {
  readonly id: string;
  readonly row: Row<F>;
  readonly field: F;
  readonly value: string;
};

export type ListDraft<F extends string> = {
  /** Wert im Entwurf, sonst der gespeicherte. */
  value: (id: string, row: Row<F>, field: F) => string;
  set: (id: string, row: Row<F>, field: F, value: string, typing?: boolean) => void;
  setMany: (edits: ReadonlyArray<DraftEdit<F>>) => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  undo: () => void;
  redo: () => void;
  endTyping: () => void;
  clearHistory: () => void;
  isDirty: (id: string, field: F) => boolean;
  /** Geänderte Zeilen mit nur den geänderten Feldern und ihrer Basisversion, für «Alle speichern». */
  changes: ReadonlyMap<string, RowDraft<F>>;
  dirtyCount: number;
  discard: () => void;
  discardRow: (id: string) => void;
  /** Nach einem Konflikt: eigene Änderung bewusst auf den neuen Serverstand setzen. */
  rebase: (id: string, version: number) => void;
  rebaseRows: (versionOf: (id: string) => number | undefined) => void;
  /** Hat jemand das Feld gespeichert, das ich im Entwurf habe (FA-708)? */
  isConflict: (id: string, row: Row<F>, field: F) => boolean;
  /** Konflikt lösen: meinen Wert behalten (neue Basis ist der Serverwert) oder den neuen übernehmen. */
  keepMine: (id: string, row: Row<F>, field: F) => void;
  takeTheirs: (id: string, field: F) => void;
  /**
   * Gespeicherte Zeilen aus dem Entwurf nehmen; fehlgeschlagene bleiben markiert. Mit `sent` bleiben Felder, die
   * während des Speicherns weiter geändert wurden, im Entwurf.
   */
  settle: (
    savedIds: ReadonlyArray<string>,
    sent?: ReadonlyMap<string, ReadonlyMap<F, string>>,
  ) => void;
};

// Nur lokale Zeilen speichern. Unveränderte Zeilen teilen ihre Referenzen über alle Schritte.
type Changes<F extends string> = ReadonlyMap<string, RowDraft<F>>;
type HistoryState<F extends string> = {
  readonly changes: Changes<F>;
  readonly past: ReadonlyArray<Changes<F>>;
  readonly future: ReadonlyArray<Changes<F>>;
  readonly typing?: { readonly id: string; readonly field: F } | undefined;
};
const MAX_STEPS = 50;
function reset<F extends string>(changes: Changes<F>): HistoryState<F> {
  return { changes, past: [], future: [] };
}

function moveStep<F extends string>(
  state: HistoryState<F>,
  from: "past" | "future",
): HistoryState<F> {
  const changes = state[from].at(-1);
  if (!changes) {
    return state;
  }
  const remaining = state[from].slice(0, -1);
  return from === "past"
    ? { changes, past: remaining, future: [...state.future, state.changes] }
    : { changes, past: [...state.past, state.changes], future: remaining };
}
function applyEdits<F extends string>(
  current: HistoryState<F>,
  edits: ReadonlyArray<DraftEdit<F>>,
  typing: boolean,
  history: boolean,
): HistoryState<F> {
  const updated = new Map(current.changes);
  for (const { id, row, field, value: next } of edits) {
    const existing = updated.get(id);
    if ((existing?.fields.get(field) ?? row[field]) === next) {
      continue;
    }
    const fields = new Map(existing?.fields);
    const base = new Map(existing?.base);
    if (next === row[field]) {
      fields.delete(field);
      base.delete(field);
    } else {
      fields.set(field, next);
      if (!base.has(field)) {
        base.set(field, row[field]);
      }
    }
    if (fields.size === 0) {
      updated.delete(id);
    } else {
      updated.set(id, { baseVersion: existing?.baseVersion ?? row.version, fields, base });
    }
  }
  if (!history) {
    return reset(updated);
  }
  const first = edits[0];
  if (
    !first ||
    !edits.some(
      ({ id, field }) =>
        updated.get(id)?.fields.get(field) !== current.changes.get(id)?.fields.get(field),
    )
  ) {
    return current;
  }
  const merge = typing && current.typing?.id === first.id && current.typing.field === first.field;
  const steps = merge ? current.past : [...current.past, current.changes].slice(-MAX_STEPS);
  // Bei nativer Textkorrektur bis zum Ausgangswert entfällt der ganze Tipp-Schritt.
  const start = steps.at(-1);
  if (
    merge &&
    start &&
    start.get(first.id)?.fields.get(first.field) === updated.get(first.id)?.fields.get(first.field)
  ) {
    return { changes: start, past: steps.slice(0, -1), future: [] };
  }
  return {
    changes: updated,
    past: steps,
    future: [],
    typing: typing ? { id: first.id, field: first.field } : undefined,
  };
}

/**
 * Entwurfsstand einer Liste (FA-554), getrennt vom Query-Cache (AGENTS.md): Änderungen bleiben lokal, bis
 * «Alle speichern» sie sendet. Die Version, die beim ersten Ändern einer Zeile galt, bleibt die Basis: ein Neuladen
 * der Liste nach einem Konflikt hebt sie nicht an, sonst würde der nächste Versuch die fremde Änderung
 * überschreiben. Ein Feld, das wieder den gespeicherten Wert hat, gilt nicht mehr als geändert.
 */
export function useListDraft<F extends string>({
  history = false,
}: { readonly history?: boolean } = {}): ListDraft<F> {
  const [state, setState] = useState<HistoryState<F>>(() => reset<F>(new Map()));
  const { changes, past, future } = state;
  const undo = useCallback(() => setState((current) => moveStep(current, "past")), []);
  const redo = useCallback(() => setState((current) => moveStep(current, "future")), []);
  const endTyping = useCallback(
    () =>
      setState((current) =>
        current.typing
          ? { changes: current.changes, past: current.past, future: current.future }
          : current,
      ),
    [],
  );
  const clearHistory = useCallback(() => setState((current) => reset(current.changes)), []);

  const value = useCallback(
    (id: string, row: Row<F>, field: F): string => changes.get(id)?.fields.get(field) ?? row[field],
    [changes],
  );

  const apply = useCallback(
    (edits: ReadonlyArray<DraftEdit<F>>, typing = false) => {
      setState((current) => applyEdits(current, edits, typing, history));
    },
    [history],
  );
  const setMany = useCallback((edits: ReadonlyArray<DraftEdit<F>>) => apply(edits), [apply]);
  const set = useCallback(
    (id: string, row: Row<F>, field: F, next: string, typing = false) =>
      apply([{ id, row, field, value: next }], typing),
    [apply],
  );
  const isDirty = useCallback(
    (id: string, field: F) => changes.get(id)?.fields.has(field) === true,
    [changes],
  );

  const discard = useCallback(() => setState(reset<F>(new Map())), []);

  const update = useCallback((apply: (map: Map<string, RowDraft<F>>) => void) => {
    setState((current) => {
      const updated = new Map(current.changes);
      apply(updated);
      return reset(updated);
    });
  }, []);

  const discardRow = useCallback((id: string) => update((map) => map.delete(id)), [update]);

  const rebaseRows = useCallback(
    (versionOf: (id: string) => number | undefined) =>
      update((map) => {
        for (const [id, row] of map) {
          const version = versionOf(id);
          if (version !== undefined) {
            map.set(id, { ...row, baseVersion: version });
          }
        }
      }),
    [update],
  );
  const rebase = useCallback(
    (id: string, version: number) => rebaseRows((key) => (key === id ? version : undefined)),
    [rebaseRows],
  );
  const isConflict = useCallback(
    (id: string, row: Row<F>, field: F) => {
      const draft = changes.get(id);
      const base = draft?.base.get(field);
      return draft?.fields.has(field) === true && base !== undefined && base !== row[field];
    },
    [changes],
  );

  const keepMine = useCallback(
    (id: string, row: Row<F>, field: F) =>
      update((map) => {
        const draft = map.get(id);
        if (draft === undefined) {
          return;
        }
        const base = new Map(draft.base);
        base.set(field, row[field]);
        const fields = new Map(draft.fields);
        // Mein Wert ist inzwischen der gespeicherte: dann gibt es nichts mehr zu speichern.
        if (fields.get(field) === row[field]) {
          fields.delete(field);
        }
        if (fields.size === 0) {
          map.delete(id);
        } else {
          map.set(id, { baseVersion: row.version, fields, base });
        }
      }),
    [update],
  );

  const takeTheirs = useCallback(
    (id: string, field: F) =>
      update((map) => {
        const draft = map.get(id);
        if (draft === undefined) {
          return;
        }
        const fields = new Map(draft.fields);
        fields.delete(field);
        const base = new Map(draft.base);
        base.delete(field);
        if (fields.size === 0) {
          map.delete(id);
        } else {
          map.set(id, { ...draft, fields, base });
        }
      }),
    [update],
  );

  const settle = useCallback(
    (savedIds: ReadonlyArray<string>, sent?: ReadonlyMap<string, ReadonlyMap<F, string>>) =>
      savedIds.length === 0
        ? undefined
        : update((map) => {
            for (const id of savedIds) {
              const row = map.get(id);
              const fields = sent?.get(id);
              if (row === undefined || fields === undefined) {
                map.delete(id);
                continue;
              }
              const newer = new Map(
                [...row.fields].filter(([field, value]) => fields.get(field) !== value),
              );
              if (newer.size === 0) {
                map.delete(id);
              } else {
                // Neue Basis erst nach dem nächsten Laden; bis dahin gilt die gespeicherte Zeile als Ausgangslage.
                map.set(id, {
                  ...row,
                  fields: newer,
                  // Gespeicherte Werte sind die neue Basis der weiter geänderten Felder.
                  base: new Map(
                    [...newer.keys()].map((field) => [
                      field,
                      fields.get(field) ?? row.base.get(field) ?? "",
                    ]),
                  ),
                });
              }
            }
          }),
    [update],
  );

  const dirtyCount = useMemo(
    () => [...changes.values()].reduce((sum, row) => sum + row.fields.size, 0),
    [changes],
  );

  return {
    value,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo,
    redo,
    endTyping,
    clearHistory,
    set,
    setMany,
    isDirty,
    changes,
    dirtyCount,
    discard,
    discardRow,
    rebase,
    rebaseRows,
    isConflict,
    keepMine,
    takeTheirs,
    settle,
  };
}
