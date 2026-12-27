import type {
  ButtonHTMLAttributes,
  ChangeEventHandler,
  HTMLAttributes,
  InputHTMLAttributes,
} from "react";
import { useId } from "react";
import { cx } from "./cx.ts";
import { Icon } from "./Icon.tsx";

export type SearchInputProps = InputHTMLAttributes<HTMLInputElement> & { label?: string };

/** InfraLink Design System: SearchInput. */
export function SearchInput({ className, label, placeholder, ...rest }: SearchInputProps) {
  return (
    <label className={cx("il-search", className)}>
      <Icon name="search" />
      <input
        type="search"
        className="il-input"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        {...rest}
      />
    </label>
  );
}

export type FieldProps = {
  onMultilineChange?: (text: string) => void;
  dirty?: boolean;
  label: string;
  id?: string;
  /** Eingabetyp: E-Mail beim Anmelden, Datum für Projekte (FA-301), Datei für Importe (Pflichtenheft 6). */
  type?: "text" | "email" | "date" | "file";
  /** Erlaubte Dateitypen bei `type="file"`, z. B. «.xlsx,.xlsm». */
  accept?: string;
  /** Grenzen bei `type="date"` im Format JJJJ-MM-TT. */
  min?: string;
  max?: string;
  autoComplete?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: ChangeEventHandler<HTMLInputElement | HTMLSelectElement>;
  placeholder?: string;
  required?: boolean;
  mono?: boolean;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  hint?: string;
  /** Fehler vom Server oder aus einer Prüfregel, mit Klartext und Lösungshinweis (Kapitel 7.3). */
  error?: string;
};

/**
 * InfraLink Design System: Field. Der Fehler hängt nur per `aria-describedby` am Feld, solange er angezeigt wird
 * (Modern Web Guidance «accessible-error-announcement»); der Hinweis immer.
 */
export function Field({
  onMultilineChange,
  dirty,
  label,
  id,
  type,
  accept,
  min,
  max,
  autoComplete,
  name,
  value,
  defaultValue,
  onChange,
  placeholder,
  required,
  mono,
  inputMode,
  maxLength,
  options,
  hint,
  error,
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const describedBy = [
    hint === undefined ? undefined : hintId,
    error === undefined ? undefined : errorId,
  ]
    .filter((entry) => entry !== undefined)
    .join(" ");
  const shared = {
    id: controlId,
    "data-dirty": dirty || undefined,
    name,
    value,
    defaultValue,
    onChange,
    required,
    "aria-invalid": error === undefined ? ("false" as const) : ("true" as const),
    "aria-describedby": describedBy === "" ? undefined : describedBy,
  };
  return (
    <div className="il-field">
      <label htmlFor={controlId}>
        {label}
        {required === true ? " *" : ""}
      </label>
      {onMultilineChange ? (
        <textarea
          {...shared}
          className={cx("il-input", mono === true && "il-mono")}
          rows={3}
          onChange={(e) => onMultilineChange(e.currentTarget.value)}
          maxLength={maxLength}
          placeholder={placeholder}
        />
      ) : options === undefined ? (
        <input
          {...shared}
          className={cx("il-input", mono === true && "il-mono")}
          type={type ?? "text"}
          accept={accept}
          min={min}
          max={max}
          autoComplete={autoComplete}
          placeholder={placeholder}
          inputMode={inputMode}
          maxLength={maxLength}
        />
      ) : (
        <select {...shared} className="il-select">
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
      {hint === undefined ? null : (
        <span id={hintId} className="il-field-hint">
          {hint}
        </span>
      )}
      {error === undefined ? null : (
        <span id={errorId} className="il-field-error">
          {error}
        </span>
      )}
    </div>
  );
}

export type InlineInputProps = InputHTMLAttributes<HTMLInputElement> & { dirty?: boolean };

/** InfraLink Design System: InlineInput. `dirty` markiert eine ungespeicherte Änderung im Entwurf (FA-554). */
export function InlineInput({ dirty, className, ...rest }: InlineInputProps) {
  return (
    <input
      {...rest}
      className={cx("il-inline-input", className)}
      data-dirty={dirty === true ? "true" : undefined}
    />
  );
}

export type ToggleProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string };

/**
 * InfraLink Design System: Toggle. Natives Kontrollkästchen mit dem Attribut `switch`; `role="switch"` und das
 * Aussehen kommen aus dem Design System, wo der Browser `switch` noch nicht kennt (Modern Web Guidance «switch»).
 */
export function Toggle({ label, className, ...rest }: ToggleProps) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      {...rest}
      {...{ switch: "" }}
      className={cx("il-toggle", className)}
    />
  );
}

export type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean };

/** InfraLink Design System: Chip (Filter, umschaltbar über `aria-pressed`). */
export function Chip({ active, className, children, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={active === true}
      {...rest}
      className={cx("il-chip", className)}
    >
      {children}
    </button>
  );
}
