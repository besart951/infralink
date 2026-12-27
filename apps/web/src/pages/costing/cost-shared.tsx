import { CommercialField as Field, InputRow, InputProblem } from "./CommercialForm.tsx";
import { use, useState } from "react";
import type { ReactNode } from "react";
import type { CommercialScope, Costing } from "../../api/cost-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Dialog, SearchInput } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { MaterialPicker } from "../materials/MaterialPicker.tsx";
export type WorkArea = {
  scope: CommercialScope;
  data: Costing;
  refresh: () => Promise<void>;
  verify: () => Promise<void>;
  edit: (active: boolean) => void;
  tell: (value: string) => void;
};
export function Failure({ error }: { error: unknown }) {
  if (!error) {
    return null;
  }
  return (
    <p role="alert">
      {problemOf(error)?.message ?? "Aktion fehlgeschlagen. Zugriff und Verbindung prüfen."}
    </p>
  );
}
export function versionText(row: { name: string; version: number }) {
  return "v" + row.version + " · " + row.name;
}
export function VersionPicker({
  label,
  value,
  rows,
  select,
  dirty,
  placeholder = "Stand wählen",
  required = false,
}: {
  label: string;
  value: string;
  rows: Array<{ id: string; name: string; version: number }>;
  select: (id: string) => void;
  dirty?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <MaterialPicker
      label={label}
      value={value}
      options={rows.map((r) => ({ value: r.id, label: versionText(r) }))}
      placeholder={placeholder}
      select={select}
      dirty={dirty}
      required={required}
    />
  );
}
export function Cancel({ busy, reset }: { busy: boolean; reset: () => void }) {
  const [discard, ask] = useState(false);
  return (
    <>
      <Button disabled={busy} onClick={() => ask(true)}>
        Verwerfen
      </Button>
      {discard ? (
        <Dialog
          open
          title="Entwurf verwerfen?"
          onRequestClose={() => ask(false)}
          footer={
            <>
              <Button variant="danger" onClick={reset}>
                Entwurf verwerfen
              </Button>
              <Button variant="primary" onClick={() => ask(false)}>
                Weiter bearbeiten
              </Button>
            </>
          }
        >
          <p>
            Alle ungespeicherten Eingaben in diesem Entwurf gehen verloren. Gespeicherte Stände
            bleiben erhalten.
          </p>
        </Dialog>
      ) : null}
      <UnsavedChangesGuard dirty formSaving={busy} onDiscard={reset} />
    </>
  );
}
export function NumberField({
  name,
  label,
  value,
  update,
  placeholder,
  integer = false,
  required = false,
}: {
  label: string;
  value: string;
  name: string;
  update: (value: string) => void;
  placeholder?: string;
  integer?: boolean;
  required?: boolean;
}) {
  return (
    <Field
      name={name}
      label={label}
      required={required}
      autoComplete="off"
      value={value}
      maxLength={19}
      inputMode={integer ? "numeric" : "decimal"}
      placeholder={placeholder}

      onChange={(e) => update(e.target.value)}
    />
  );
}
const limit = 8;
export function Entries<T>({
  title,
  rows,
  identify,
  describe,
  children,
  add,
}: {
  title: string;
  rows: Array<T>;
  identify: (value: T) => string;
  describe: (value: T) => string;
  children: (value: T, index: number) => ReactNode;
  add?: { label: string; action: () => void };
}) {
  const [term, search] = useState(""),
    [offset, page] = useState(0);
  const problem = use(InputProblem);
  const [seen, remember] = useState<typeof problem>();
  if (problem !== seen) {
    remember(problem);
    if (problem?.row) {
      const index = rows.findIndex((v) => identify(v) === problem.row);
      if (index >= 0) {
        search("");
        page(Math.floor(index / limit) * limit);
      }
    }
  }
  const q = term.trim().toLowerCase();
  const selected = rows
    .map((value, i) => ({ value, i }))
    .filter(({ value, i }) => !q || (i + 1 + " " + describe(value)).toLowerCase().includes(q));
  const start = offset < selected.length ? offset : 0;
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <strong>
          {title} · {rows.length}
        </strong>
        <div className="app-eng-actions">
          {term || rows.length > limit ? (
            <search>
              <SearchInput
                label={title + " filtern"}
                placeholder={title + " filtern"}
                value={term}
                onChange={(e) => {
                  search(e.target.value);
                  page(0);
                }}
              />
            </search>
          ) : null}
          {selected.length > limit ? (
            <>
              <span>
                {start + 1}–{Math.min(start + limit, selected.length)} von {selected.length}
              </span>
              <Button
                disabled={!start}
                aria-label={"Zurück · " + title}
                onClick={() => page(start - limit)}
              >
                Zurück
              </Button>
              <Button
                disabled={start + limit >= selected.length}
                aria-label={"Weiter · " + title}
                onClick={() => page(start + limit)}
              >
                Weiter
              </Button>
            </>
          ) : null}
          {add ? (
            <Button
              icon="plus"
              onClick={() => {
                search("");
                page(Math.floor(rows.length / limit) * limit);
                add.action();
              }}
            >
              {add.label}
            </Button>
          ) : null}
        </div>
      </div>
      {q && !selected.length ? <p role="status">Keine Treffer. Filter anpassen.</p> : null}
      {selected.slice(start, start + limit).map(({ value, i }) => (
        <div className="app-cost-entry" key={identify(value)}>
          <InputRow value={identify(value)}>{children(value, i)}</InputRow>
        </div>
      ))}
    </div>
  );
}
export function replaceRow<T>(rows: Array<T>, index: number, patch: Partial<T>) {
  return rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
}
