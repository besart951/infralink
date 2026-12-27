import type { FocusEvent, ReactNode } from "react";
import { Fragment, useId, useState } from "react";
import { Button, IconButton } from "./actions.tsx";
import type { BacnetType } from "./data.tsx";
import { Flag, Tag, TypeBadge } from "./data.tsx";
import { Icon } from "./Icon.tsx";
import { Toggle } from "./inputs.tsx";

export type FieldDeviceRowProps = {
  responsibility?: "P" | "U";
  layout?: "table" | "list";
  code: string;
  name: string;
  subtitle?: string;
  objectCount?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onToggle?: (open: boolean) => void;
  onSpec?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  children?: ReactNode;
};

/** InfraLink Design System: FieldDeviceRow. Flache Zeile mit aufklappbarer Objekttabelle, keine Karte. */
export function FieldDeviceRow(props: FieldDeviceRowProps) {
  const subtitleId = useId();
  const [ownOpen, setOwnOpen] = useState(props.defaultOpen === true);
  const open = props.open ?? ownOpen;
  function toggle() {
    if (props.onToggle === undefined) {
      setOwnOpen(!open);
    } else {
      props.onToggle(!open);
    }
  }
  const actions = (
    <div className="il-fd-actions">
      <IconButton
        icon="spec"
        label={`Spezifikation ${props.code}`}
        size="sm"
        disabled={!props.onSpec}
        onClick={props.onSpec}
      />
      <IconButton
        icon="copy"
        label={`${props.code} duplizieren (nächste Position)`}
        size="sm"
        disabled={!props.onDuplicate}
        onClick={props.onDuplicate}
      />
      <IconButton
        icon="trash"
        label={`${props.code} löschen`}
        size="sm"
        danger
        disabled={!props.onDelete}
        onClick={props.onDelete}
      />
    </div>
  );
  if (props.layout === "table") {
    const suffix = "_" + props.code;
    const stem = props.name.endsWith(suffix) ? props.name.slice(0, -suffix.length) : props.name;
    return (
      <tbody className="il-fd">
        <tr className="il-fd-head" onClick={toggle}>
          <th scope="row">
            <button
              type="button"
              className="il-fd-toggle"
              aria-label={props.code + " " + props.name}
              aria-expanded={open}
              aria-describedby={props.subtitle ? subtitleId : undefined}
            >
              <Icon name="chevron" className="il-tree-chev" />
              <span>{props.code}</span>
            </button>
          </th>
          <td className="il-fd-system">
            {props.responsibility ? (
              <span title={props.responsibility === "P" ? "Planer" : "Unternehmer"}>
                {props.responsibility + " · " + stem}
              </span>
            ) : (
              stem
            )}
          </td>
          <td className="il-fd-sub" id={subtitleId}>
            {props.subtitle}
          </td>
          <td className="il-fd-count">
            <span>{props.objectCount ?? 0} Obj.</span>
            <div className="il-fd-tools" onClick={(event) => event.stopPropagation()}>
              {actions}
            </div>
          </td>
        </tr>
        {open ? (
          <tr className="il-fd-detail">
            <td colSpan={4}>
              <div className="il-fd-body">{props.children}</div>
            </td>
          </tr>
        ) : null}
      </tbody>
    );
  }
  return (
    <div className="il-fd">
      {/* Die ganze Zeile klappt per Maus auf; für Tastatur und Screenreader ist der Knopf mit aria-expanded da. */}

      <div className="il-fd-head" onClick={toggle}>
        <div className="il-fd-left">
          <span aria-hidden="true" className="il-fd-chev">
            <Icon name="chevron" className="il-tree-chev" />
          </span>
          <div className="il-fd-labels">
            <button
              type="button"
              className="il-fd-toggle"
              aria-describedby={props.subtitle ? subtitleId : undefined}
              aria-expanded={open}
              onClick={(event) => {
                event.stopPropagation();
                toggle();
              }}
            >
              <Tag>{props.code}</Tag> <span className="il-fd-name">{props.name}</span>
            </button>
            {props.subtitle ? (
              <span id={subtitleId} className="il-fd-sub">
                {props.subtitle}
              </span>
            ) : null}
          </div>
        </div>

        <div className="il-fd-right" onClick={(event) => event.stopPropagation()}>
          {actions}
          <Tag variant="count">{props.objectCount ?? 0} Obj.</Tag>
        </div>
      </div>
      {open ? <div className="il-fd-body">{props.children}</div> : null}
    </div>
  );
}

export const HW_POINT_TYPES = ["DO", "AO", "DI", "AI"] as const;
export type HwPointType = (typeof HW_POINT_TYPES)[number];

export type ObjectRow = {
  /** Schlüssel der Zeile; ohne Angabe der Object Name. */
  id?: string;
  type: BacnetType;
  address: string;
  name: string;
  description: string;
  stateText?: string;
  nc?: number;
  /** HW-Punkte als Anzahl pro Typ wie Excel-Spalten AP–AS, z. B. MI01 DI 3 (PR-20). */
  hw?: Partial<Record<HwPointType, number>>;
  alarm?: boolean;
  role?: "P" | "U";
  deviation?: boolean;
  optional?: boolean;
  active?: boolean;
};
/** Spalten, die eine Liste inline bearbeiten kann (FA-554). */
export type ObjectEditColumn = "description" | "stateText" | "nc";

export type ObjectTableProps = {
  columns?: ReadonlyArray<ObjectColumn> | undefined;
  renderDetail?: (row: ObjectRow) => ReactNode;
  renderFlags?: (row: ObjectRow, flags: ReactNode) => ReactNode;
  renderNameAction?: (row: ObjectRow) => ReactNode;
  renderActions?: (row: ObjectRow) => ReactNode;
  rows: ReadonlyArray<ObjectRow>;
  onToggle?: (row: ObjectRow, active: boolean) => void;
  /** Bearbeitbare Zelle, z. B. ein `InlineInput` mit Entwurfsstand; `undefined` zeigt den Wert lesend. */
  renderEdit?: (row: ObjectRow, column: ObjectEditColumn) => ReactNode;
};

export const OBJECT_COLUMNS = [
  "Typ",
  "Adr.",
  "BACnet Object Name",
  "Description",
  "Zustandstext",
  "NC",
  "Flags",
  "Aktiv",
] as const;
export type ObjectColumn = (typeof OBJECT_COLUMNS)[number];

/** FA-552: Der Browser berücksichtigt fixierte Nachbarzellen beim Tabben nicht. */
function revealControl(event: FocusEvent<HTMLTableElement>) {
  const table = event.currentTarget;
  const scroller = table.parentElement;
  const cell = event.target.closest("td");
  const name = cell?.parentElement?.querySelector(".il-td-name");
  if (!scroller || !name || cell === name || scroller.scrollLeft === 0) {
    return;
  }
  const focus = event.target.getBoundingClientRect();
  const pinned = name.getBoundingClientRect();
  if (focus.left < pinned.right && focus.right > pinned.left) {
    scroller.scrollLeft -= pinned.right - focus.left + scroller.clientLeft;
  }
}

/** InfraLink Design System: ObjectTable. Native Tabelle mit Spaltenköpfen; Bedienelemente per Tab erreichbar. */
export function ObjectTable({
  rows,
  onToggle,
  renderEdit,
  columns = OBJECT_COLUMNS,
  renderDetail,
  renderFlags,
  renderNameAction,
  renderActions,
}: ObjectTableProps) {
  const cell = (row: ObjectRow, column: ObjectEditColumn, fallback: ReactNode) =>
    renderEdit?.(row, column) ?? fallback;
  const hasDescription = columns.includes("Description");
  function renderCell(row: ObjectRow, column: ObjectColumn): ReactNode {
    switch (column) {
      case "Typ":
        return (
          <td key={column}>
            <TypeBadge type={row.type} />
          </td>
        );
      case "Adr.":
        return (
          <td key={column} className="il-td-addr">
            {row.address}
            {row.optional === true && row.active !== true ? (
              <span className="app-object-inactive">Inaktiv</span>
            ) : null}
          </td>
        );
      case "BACnet Object Name":
        return (
          <td key={column} className="il-td-name">
            {hasDescription ? null : renderActions?.(row)}
            {row.name}
            {renderNameAction?.(row)}
          </td>
        );
      case "Description":
        return (
          <td key={column}>
            {renderActions?.(row)}
            {cell(row, "description", row.description)}
          </td>
        );
      case "Zustandstext":
        return (
          <td key={column} className="il-td-meta">
            {cell(row, "stateText", row.stateText ?? "–")}
          </td>
        );
      case "NC":
        return (
          <td key={column} className="il-td-addr">
            {cell(row, "nc", row.nc ?? "–")}
          </td>
        );
      case "Flags": {
        const flags = (
          <span className="il-td-flags">
            {HW_POINT_TYPES.flatMap((point) => {
              const count = row.hw?.[point] ?? 0;
              return count > 0 ? [<Flag key={point} kind="hw">{`${point} ${count}`}</Flag>] : [];
            })}
            {row.alarm === true ? <Flag kind="alarm">ALM</Flag> : null}
            {row.role === "P" && renderFlags ? <Flag>P</Flag> : null}
            {row.role === "U" ? <Flag kind="u">U</Flag> : null}
            {row.deviation === true ? <Flag kind="deviation">Abw.</Flag> : null}
          </span>
        );
        return <td key={column}>{renderFlags?.(row, flags) ?? flags}</td>;
      }
      case "Aktiv":
        return (
          <td key={column}>
            {row.optional === true ? (
              <Toggle
                label={`Optionales Objekt ${row.address}`}
                checked={row.active === true}
                readOnly={onToggle === undefined}
                onChange={
                  onToggle === undefined
                    ? undefined
                    : (event) => onToggle(row, event.target.checked)
                }
              />
            ) : (
              <span className="il-td-base">Basis</span>
            )}
          </td>
        );
      default: {
        const unknown: never = column;
        return unknown;
      }
    }
  }
  return (
    <table className="il-table app-objects" onFocusCapture={revealControl}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column}
              className={column === "BACnet Object Name" ? "app-name-heading" : undefined}
              scope="col"
            >
              {column === "NC" ? <abbr title="Meldeklasse">NC</abbr> : column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const on = row.optional !== true || row.active === true;
          const detail = renderDetail?.(row);
          return (
            <Fragment key={row.id ?? row.name}>
              <tr data-off={on ? undefined : "true"}>
                {columns.map((column) => renderCell(row, column))}
              </tr>
              {detail === undefined || detail === null ? null : (
                <tr>
                  <td colSpan={columns.length}>{detail}</td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

export type TemplateObject = {
  type: BacnetType;
  address: string;
  text: string;
  optional?: boolean;
};
export type TemplateCardProps = {
  category: string;
  pattern: string;
  title: string;
  objects: ReadonlyArray<TemplateObject>;
  defaultOpen?: boolean;
  onCreate?: () => void;
};

/** InfraLink Design System: TemplateCard (Eintrag im Katalog der AT-Funktionen). */
export function TemplateCard({
  category,
  pattern,
  title,
  objects,
  defaultOpen,
  onCreate,
}: TemplateCardProps) {
  const [open, setOpen] = useState(defaultOpen === true);
  const base = objects.filter((object) => object.optional !== true);
  const counts = new Map<BacnetType, number>();
  for (const object of base) {
    counts.set(object.type, (counts.get(object.type) ?? 0) + 1);
  }
  return (
    <div className="il-tpl">
      <button
        type="button"
        className="il-tpl-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <div>
          <div className="il-tpl-cat">
            {category} · <span className="il-tpl-pattern">{pattern}</span>
          </div>
          <div
            className={
              title === "Anlageteil " + category && !open ? "il-visually-hidden" : "il-tpl-name"
            }
          >
            {title}
          </div>
        </div>
        <Icon name="chevron" className="il-tree-chev" />
      </button>
      <div className="il-tpl-pills">
        {[...counts].map(([type, count]) => (
          <TypeBadge key={type} type={type} count={count} />
        ))}
      </div>
      {open ? (
        <div className="il-tpl-objs">
          {objects.map((object) => (
            <div
              key={`${object.type}${object.address}`}
              className="il-tpl-obj"
              data-optional={object.optional === true ? "true" : undefined}
            >
              <TypeBadge type={object.type} />
              <span className="il-tpl-addr">_{object.address}</span>
              <span className="il-tpl-text">
                {object.text}
                {object.optional === true ? " (optional)" : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="il-tpl-foot">
        <span>
          {base.length} Basis · {objects.length - base.length} optional
        </span>
        {onCreate === undefined ? null : (
          <Button variant="accent" size="sm" icon="copy" onClick={onCreate}>
            Kopieren & Erstellen
          </Button>
        )}
      </div>
    </div>
  );
}
