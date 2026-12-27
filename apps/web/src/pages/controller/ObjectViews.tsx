import { useState } from "react";
import type { ObjectColumn } from "../../design-system/index.ts";
import {
  Button,
  Icon,
  IconButton,
  Dialog,
  Field,
  OBJECT_COLUMNS,
} from "../../design-system/index.ts";
import type { ControllerSearch } from "./controller-search.ts";
import type { NamedView, ObjectView } from "./object-views.ts";
import { IDENTITY_COLUMN, readViews, writeViews } from "./object-views.ts";

type Props = {
  readonly plants?: ReadonlyMap<string, number>;
  readonly storageKey: string;
  readonly columns: ReadonlyArray<ObjectColumn> | undefined;
  readonly search: ControllerSearch;
  readonly onApply: (view: ObjectView | undefined) => void;
};

export function ObjectViews(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        Ansichten verwalten <Icon name="settings" />
      </Button>
      {open ? <ViewDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function columnOrder(visible: ReadonlyArray<ObjectColumn>) {
  return [...visible, ...OBJECT_COLUMNS.filter((column) => !visible.includes(column))];
}
function ViewDialog({
  plants,
  storageKey,
  columns,
  search,
  onApply,
  onClose,
}: Props & { readonly onClose: () => void }) {
  const [views, setViews] = useState(() => readViews(storageKey));
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState<ReadonlyArray<ObjectColumn>>(columns ?? OBJECT_COLUMNS);
  const [order, setOrder] = useState(() => columnOrder(visible));
  const saved = views.find((entry) => entry.name === selected);
  const filters = saved?.search ?? search;
  const summary = [
    filters.q && `«${filters.q}»`,
    filters.typ,
    filters.plantId && `Anlage ${plants?.get(filters.plantId) ?? "ohne Geräte"}`,
    filters.responsibility,
    filters.deviation && "Abweichungen",
    filters.errors && "Fehler",
  ]
    .filter(Boolean)
    .join(" · ");
  function choose(next: string) {
    const items = views.find((entry) => entry.name === next)?.columns ?? columns ?? OBJECT_COLUMNS;
    setSelected(next);
    setOrder(columnOrder(items));
    setVisible(items);
    setName("");
    setError("");
    setDeleting(false);
  }
  function move(index: number, to: number) {
    const column = order[index];
    if (!column || to < 0 || to >= order.length) {
      return;
    }
    const next = [...order];
    next.splice(index, 1);
    next.splice(to, 0, column);
    setOrder(next);
  }
  function write(next: ReadonlyArray<NamedView>) {
    const result = writeViews(storageKey, views, next);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setViews(next);
    return true;
  }
  function apply() {
    const view = { columns: order.filter((column) => visible.includes(column)), search: filters };
    const title = name.trim();
    if (title) {
      if (views.some((entry) => entry.name === title)) {
        setError("Dieser Name ist bereits vergeben. Bitte einen neuen Namen wählen.");
        return;
      }
      if (!write([...views, { ...view, name: title }])) {
        return;
      }
    }
    onApply(view);
    onClose();
  }
  return (
    <Dialog
      open
      title="Ansichten der Objektliste"
      onClose={onClose}
      footer={
        <div className="app-view-buttons">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onApply(undefined);
              onClose();
            }}
          >
            Standard wiederherstellen
          </Button>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" disabled={deleting} onClick={apply}>
            {name.trim() ? "Speichern und anwenden" : "Anwenden"}
          </Button>
        </div>
      }
    >
      <div className="app-saved-views">
        <Field
          label="Gespeicherte Ansichten"
          value={selected}
          options={[
            { value: "", label: "Aktuelle Ansicht" },
            ...views.map((entry) => ({ label: entry.name, value: entry.name })),
          ]}
          onChange={(event) => choose(event.target.value)}
        />
        {saved ? (
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              if (!deleting) {
                setDeleting(true);
                return;
              }
              if (write(views.filter((view) => view.name !== selected))) {
                choose("");
              }
            }}
          >
            {deleting ? "Löschen bestätigen" : "Löschen"}
          </Button>
        ) : null}
      </div>
      <div className="il-field-hint app-view-summary" role="status">
        Filter · {summary || "Alle Objekte"}
      </div>
      <fieldset className="app-view-columns">
        <legend className="il-panel-label">Spalten und Reihenfolge</legend>
        {order.map((column, index) => (
          <div key={column}>
            <label>
              <input
                type="checkbox"
                disabled={column === IDENTITY_COLUMN}
                checked={visible.includes(column)}
                onChange={(event) =>
                  setVisible(
                    event.target.checked
                      ? [...visible, column]
                      : visible.filter((item) => item !== column),
                  )
                }
              />
              {column}
            </label>
            <IconButton
              icon="chevron"
              className="app-move-up"
              size="sm"
              label={`Nach oben · ${column}`}
              aria-disabled={index === 0}
              tabIndex={index === 0 ? -1 : 0}
              onClick={() => move(index, index - 1)}
            />
            <IconButton
              icon="chevron"
              className="app-move-down"
              size="sm"
              label={`Nach unten · ${column}`}
              aria-disabled={index === order.length - 1}
              tabIndex={index === order.length - 1 ? -1 : 0}
              onClick={() => move(index, index + 1)}
            />
          </div>
        ))}
      </fieldset>
      <Field
        label="Name der Ansicht"
        autoComplete="off"
        value={name}
        maxLength={60}
        placeholder="Optional, z. B. Prüfung"
        onChange={(event) => {
          setName(event.target.value);
          setError("");
        }}
        hint="Mit Namen werden Spalten und Filter in diesem Browser für Ihr Konto und diesen Controller gespeichert."
      />
      {error ? (
        <div role="alert" className="il-field-error">
          {error}
        </div>
      ) : null}
    </Dialog>
  );
}
