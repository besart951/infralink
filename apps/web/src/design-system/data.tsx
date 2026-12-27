import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { InlineInput } from "./inputs.tsx";

export const BACNET_TYPES = [
  "AI",
  "AO",
  "AV",
  "BI",
  "BO",
  "BV",
  "MI",
  "MO",
  "MV",
  "CA",
  "EE",
  "LP",
  "NC",
  "SC",
  "TL",
] as const;
export type BacnetType = (typeof BACNET_TYPES)[number];

const COLORED_TYPES: ReadonlySet<BacnetType> = new Set([
  "AI",
  "AO",
  "AV",
  "BI",
  "BO",
  "BV",
  "MI",
  "MO",
  "MV",
  "CA",
  "EE",
  "SC",
]);

function typeClass(type: BacnetType): string {
  return `il-type-${COLORED_TYPES.has(type) ? type : "other"}`;
}

export type TypeBadgeProps = { type: BacnetType; count?: number };

/** InfraLink Design System: TypeBadge. Der Typcode steht immer im Text, Farbe ist nie das einzige Merkmal. */
export function TypeBadge({ type, count }: TypeBadgeProps) {
  return (
    <span className={cx("il-type", typeClass(type))}>
      {count === undefined ? type : `${count}× ${type}`}
    </span>
  );
}

export type FlagProps = { kind?: "hw" | "alarm" | "u" | "deviation"; children?: ReactNode };

/** InfraLink Design System: Flag. */
export function Flag({ kind, children }: FlagProps) {
  return <span className={cx("il-flag", kind !== undefined && `il-flag-${kind}`)}>{children}</span>;
}

export type TagProps = { variant?: "code" | "count"; className?: string; children?: ReactNode };

/** InfraLink Design System: Tag (BKS-Code oder Zähler). */
export function Tag({ variant, className, children }: TagProps) {
  return (
    <span className={cx("il-tag", variant === "count" && "il-tag-count", className)}>
      {children}
    </span>
  );
}

export type TypeRailProps = {
  compact?: boolean;
  counts: Partial<Record<BacnetType, number>>;
  active?: BacnetType;
  onSelect?: (type: BacnetType) => void;
};

/** InfraLink Design System: TypeRail. Kompakte Chips oder Breite nach Anzahl; Klick filtert nach Typ. */
export function TypeRail({ counts, active, onSelect, compact = false }: TypeRailProps) {
  return (
    <div className="il-rail" role="group" aria-label="Objekttypen">
      {BACNET_TYPES.flatMap((type) => {
        const count = counts[type] ?? 0;
        if (count === 0 && active !== type) {
          return [];
        }
        return [
          <button
            key={type}
            type="button"
            className={cx("il-rail-seg", typeClass(type))}
            style={compact ? undefined : { flexGrow: count }}
            title={`${type}: ${count}`}
            aria-pressed={active === type}
            onClick={onSelect === undefined ? undefined : () => onSelect(type)}
          >
            <b>{count}</b> {type}
          </button>,
        ];
      })}
    </div>
  );
}

export type MetaItem = {
  label: string;
  value: string;
  editable?: boolean;
  dirty?: boolean;
  tone?: "ok" | "bad" | "accent";
};
export type MetaBarProps = { items: ReadonlyArray<MetaItem> };

/** InfraLink Design System: MetaBar. */
export function MetaBar({ items }: MetaBarProps) {
  return (
    <div className="il-meta">
      {items.map((item) => (
        <span key={item.label}>
          <span className="il-meta-label">{item.label}:</span>
          {item.editable === true ? (
            <InlineInput
              defaultValue={item.value}
              aria-label={item.label}
              dirty={item.dirty}
              size={Math.max(item.value.length, 6)}
            />
          ) : (
            <span
              className={cx("il-meta-value", item.tone !== undefined && `il-meta-${item.tone}`)}
            >
              {item.value}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
