import type { Schematic } from "@infralink/domain";
import type { ComponentProps } from "react";
import { useId } from "react";
import {
  airflowBalance,
  centralFlows,
  HW_POINTS,
  PLAN_LIMITS,
  planIo,
  planQuestions,
} from "@infralink/domain";
import { Button, Field, Tag } from "../../design-system/index.ts";
import type { PlanAction, PlanLink, FieldState } from "./plan-edit.ts";
import { flowLabel, refNumber, itemCount, validAmount } from "./plan-edit.ts";

const stateLabel = (state: FieldState) =>
  state === "conflict" ? " · Konflikt" : state === "changed" ? " · geändert" : "";

export function PlanField({
  state,
  label,
  ...props
}: ComponentProps<typeof Field> & { readonly state: FieldState }) {
  const missing = props.required && !props.value?.trim();
  return (
    <div data-plan-field={state}>
      <Field
        {...props}
        label={label + stateLabel(state)}
        {...(missing ? { error: "Bitte " + label + " eingeben." } : {})}
      />
    </div>
  );
}

export function Quantity({
  state,
  label,
  value,
  change,
  integer = false,
}: {
  readonly state: FieldState;
  readonly label: string;
  readonly value: number | null;
  readonly change: (value: number | null) => void;
  readonly integer?: boolean;
}) {
  const max = integer ? PLAN_LIMITS.io : PLAN_LIMITS.airflow;
  const invalid = !validAmount(value, integer);
  const error = useId();
  return (
    <label className="il-field" data-plan-field={state}>
      <span>
        {label}
        {state ? <small>{stateLabel(state)}</small> : null}
      </span>
      <input
        className="il-input il-mono"
        type="number"
        min={0}
        max={max}
        step={integer ? 1 : "any"}
        inputMode={integer ? "numeric" : "decimal"}
        value={value ?? ""}
        placeholder="offen"
        aria-invalid={invalid}
        aria-describedby={invalid ? error : undefined}
        onChange={(e) => change(e.target.value === "" ? null : e.target.valueAsNumber)}
      />
      {invalid ? (
        <span className="il-field-error" id={error}>
          {integer ? "Ganze Zahl" : "Wert"} 0–{max}
        </span>
      ) : null}
    </label>
  );
}

type Props = PlanAction & {
  readonly page: number;
  readonly drawing: Schematic;
  readonly links: ReadonlyArray<PlanLink>;
};

export function PlanBalance({ fieldState, drawing, links, page, editable, change, select }: Props) {
  const info = drawing.pages[page - 1];
  if (!info) {
    return null;
  }
  const rooms = drawing.rooms.filter((r) => r.page === page);
  const capacity = centralFlows(info.capacity);
  const flows = airflowBalance(rooms, info.capacity);
  const io = planIo(
    drawing.positions,
    links.map((l) => l.device),
  );
  const issues = planQuestions(drawing).filter((q) => q.page === null || q.page === page);
  const notes = issues.filter((q) => !q.zoneId && !q.positionId && q.message !== info.note);
  const questions = drawing.positions.filter((p) => p.note.trim() && p.page === page);
  const update = (value: Partial<typeof info>) =>
    change({
      ...drawing,
      pages: drawing.pages.map((p, i) => (i === page - 1 ? { ...p, ...value } : p)),
    });
  return (
    <>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>Luftbilanz</h3>
          <Tag>Seite {page}</Tag>
        </div>
        <table className="plan-counts">
          <caption>{itemCount(rooms.length, "Planraum", "Planräume")} · m³/h</caption>
          <thead>
            <tr>
              <th scope="col">Luftstrom</th>
              <th scope="col">Summe</th>
              <th scope="col">Differenz</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["Zuluft", flows.supply],
                ["Abluft", flows.extract],
              ] as const
            ).map(([label, direction]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>
                  {rooms.length ? flowLabel(direction.total) : "offen"}
                  {direction.missing ? "*" : ""}
                </td>
                <td className={direction.difference ? "plan-warning" : ""}>
                  {(direction.difference ?? 0) > 0 ? "+" : ""}
                  {flowLabel(direction.difference)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <fieldset disabled={!editable} className="plan-form">
          <legend>Zentrale · Lmax (m³/h)</legend>
          <div className="plan-split">
            <Quantity
              state={fieldState("supply")}
              label="Zuluft"
              value={capacity.supply}
              change={(supply) => update({ capacity: { ...capacity, supply } })}
            />
            <Quantity
              state={fieldState("extract")}
              label="Abluft"
              value={capacity.extract}
              change={(extract) => update({ capacity: { ...capacity, extract } })}
            />
          </div>
        </fieldset>
        {notes.length ? (
          <div className="plan-alert">
            {flows.supply.missing || flows.extract.missing
              ? "* Teilwerte. Fehlende Luftmengen ergänzen."
              : capacity.supply === null || capacity.extract === null
                ? "Zentralwert fehlt."
                : "Summen und Zentralwert weichen voneinander ab. Auslegung prüfen."}
          </div>
        ) : null}
      </section>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>I/O im Plan</h3>
          <Tag>{itemCount(io.objects, "Objekt")}</Tag>
        </div>
        <table className="plan-counts">
          <caption>
            {itemCount(io.devices, "verknüpftes Gerät", "verknüpfte Geräte")} ·{" "}
            {itemCount(drawing.positions.length, "Position", "Positionen")}
          </caption>
          <thead>
            <tr>
              <th scope="col">Stand</th>
              {HW_POINTS.map((k) => (
                <th key={k} scope="col">
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Geschätzt</th>
              {HW_POINTS.map((k) => (
                <td key={k}>
                  {io.estimated[k] ?? "–"}
                  {io.missing[k] && io.estimated[k] !== null ? "*" : ""}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Offen</th>
              {HW_POINTS.map((k) => (
                <td key={k}>{io.missing[k]}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Bestätigt</th>
              {HW_POINTS.map((k) => (
                <td key={k}>{io.confirmed[k]}</td>
              ))}
            </tr>
          </tbody>
        </table>
        <small>
          – unbekannt · * Teilsumme. Bestätigt sind ausschliesslich Anschlüsse gespeicherter
          Objekte.
        </small>
      </section>
      <section className="plan-section">
        <div className="plan-headline">
          <h3>Klärfälle</h3>
          <Tag>Seite {page}</Tag>
        </div>
        <fieldset className="plan-form" disabled={!editable}>
          <PlanField
            state={fieldState("note")}
            label="Verweise und offene Fragen"
            value={info.note}
            maxLength={2000}
            onChange={(e) => update({ note: e.target.value })}
          />
        </fieldset>
        {issues.map(({ zoneId, message }) =>
          zoneId ? (
            <Button
              key={zoneId}
              className="plan-question"
              size="sm"
              variant="ghost"
              onClick={() => select({ kind: "zone", id: zoneId })}
            >
              {message}
            </Button>
          ) : null,
        )}
        {questions.map((p) => (
          <Button
            key={p.id}
            className="plan-question"
            size="sm"
            variant="ghost"
            onClick={() => select({ kind: "position", id: p.id })}
          >
            {refNumber(drawing.positions.indexOf(p))} · {p.note}
          </Button>
        ))}
        <small>
          Fehlende Signalarten und Schnittstellen stehen bei der jeweiligen Position und in den
          Planungslisten.
        </small>
      </section>
    </>
  );
}
