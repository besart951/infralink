import type { ReactNode } from "react";
import { useRef } from "react";
import type { ListDraft } from "../drafts/use-list-draft.ts";
import { ConflictCell } from "./controller/ConflictCell.tsx";

/** FA-708. Nur das betroffene Feld wird auf den neuen Serverstand gesetzt. */
export function StructureDraftField<F extends string>({
  row,
  draft,
  field,
  label,
  children,
  onTakeTheirs,
  onResolved,
  saving,
}: {
  readonly row: Readonly<Record<F, string>> & { readonly id: string; readonly version: number };
  readonly draft: ListDraft<F>;
  readonly field: F;
  readonly label: string;
  readonly children: ReactNode;
  readonly onTakeTheirs?: () => void;
  readonly onResolved: () => void;
  readonly saving: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} className="app-field-conflict" data-dirty={draft.isDirty(row.id, field)}>
      {children}
      {!saving && draft.isConflict(row.id, row, field) ? (
        <ConflictCell
          label={label}
          mine={draft.value(row.id, row, field)}
          theirs={row[field]}
          onKeepMine={() => draft.keepMine(row.id, row, field)}
          onTakeTheirs={() => {
            draft.takeTheirs(row.id, field);
            onTakeTheirs?.();
          }}
          onResolved={() => {
            onResolved();
            root.current?.querySelector<HTMLElement>("input, textarea")?.focus();
          }}
        />
      ) : null}
    </div>
  );
}
