import { Fragment, useState, useId } from "react";
import { HW_POINTS, isOneOf, pointKey } from "@infralink/domain";
import type { HwPoint } from "@infralink/domain";
import type { Wiring, ChannelInput, ModuleInput } from "../../api/hardware-queries.ts";
import { Button, Field, InlineInput, Toggle } from "../../design-system/index.ts";
import { issueTitles, pointText, withCapacity } from "./hardware-edit.ts";
import type { Balance } from "./hardware-edit.ts";
import { HardwarePoints } from "./HardwarePoints.tsx";
import { stateLabel } from "./wiring-output.ts";

const kinds = HW_POINTS.map((value) => ({ value, label: value }));
const perPage = 24;
type Props = {
  unit: ModuleInput;
  baseline: ModuleInput | undefined;
  plan: Wiring;
  balance: Balance;
  index: number;
  editable: boolean;
  update: (m: ModuleInput) => void;
  remove: () => void;
};
export function ChannelEditor({
  unit,
  baseline,
  plan,
  balance,
  index,
  editable,
  update,
  remove,
}: Props) {
  const [pick, select] = useState<string>();
  const prefix = useId();
  const [kind, setKind] = useState<HwPoint>("DI");
  const [count, setCount] = useState("1");
  const [page, setPage] = useState(0);
  const current = Math.max(0, Math.min(page, Math.ceil(unit.channels.length / perPage) - 1));
  const start = current * perPage;
  const previous = new Map(baseline?.channels.map((c) => [c.id, c]));
  const names = new Map([
    ...Object.entries(plan.previousNames),
    ...plan.needs.map((n) => [n.id, n.name] as const),
  ]);
  const errors = balance.errors.filter((e) => e.moduleIndex === index);
  const error = (code: keyof typeof issueTitles) =>
    errors.some((e) => e.code === code) ? issueTitles[code] : undefined;
  const size = Number(count);
  const valid = /^[1-9][0-9]*$/.test(count) && unit.channels.length + size <= 1024;
  function change(i: number, c: ChannelInput) {
    update({ ...unit, channels: unit.channels.map((v, n) => (n === i ? c : v)) });
  }
  return (
    <div className="app-eng-stack">
      {editable ? (
        <div className="app-eng-fields">
          <Field
            label="Steckplatz"
            mono
            error={error("SLOT")}
            hint={unit.slot !== baseline?.slot ? "Geändert" : undefined}
            value={unit.slot}
            required
            maxLength={100}
            onChange={(e) => update({ ...unit, slot: e.target.value })}
          />
          <Field
            label="Modulbezeichnung"
            error={error("MODULE_NAME")}
            hint={unit.label !== baseline?.label ? "Geändert" : undefined}
            required
            maxLength={100}
            value={unit.label}
            onChange={(e) => update({ ...unit, label: e.target.value })}
          />
          <Field
            label="Kanalart"
            value={kind}
            options={kinds}
            onChange={(e) => {
              const v = e.target.value;
              if (isOneOf(HW_POINTS, v)) {
                setKind(v);
              }
            }}
          />
          <Field
            label="Anzahl"
            error={
              !valid
                ? "Bitte eine ganze Anzahl ab 1 eingeben. Ein Modul fasst bis 1’024 Kanäle."
                : error("EMPTY")
            }
            value={count}
            inputMode="numeric"
            maxLength={4}
            onChange={(e) => setCount(e.target.value)}
          />
          <Button
            disabled={!valid}
            onClick={() => {
              setPage(Math.floor(unit.channels.length / perPage));
              update(withCapacity(unit, kind, size));
            }}
          >
            Kanäle hinzufügen
          </Button>
        </div>
      ) : (
        <strong>
          <span className="il-mono">{unit.slot}</span> · {unit.label}
        </strong>
      )}
      {errors.length ? (
        <div className="app-eng-actions">
          {Array.from(
            new Set(
              errors.flatMap((e) =>
                e.channelIndex === null ? [] : [Math.floor(e.channelIndex / perPage)],
              ),
            ),
          ).map((n) => (
            <Button
              key={n}
              data-channel-errors=""
              size="sm"
              onClick={() => {
                setPage(n);
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLElement>(".app-eng-channels [aria-invalid=true]")
                    ?.focus(),
                );
              }}
            >
              Fehler auf Seite {n + 1} prüfen
            </Button>
          ))}
        </div>
      ) : null}
      {unit.channels.length ? (
        <div className="app-table-scroll" tabIndex={0} role="region" aria-label="Anschlüsse">
          <table className="il-table app-table app-eng-channels">
            <caption className="il-visually-hidden">Anschlüsse {unit.label}</caption>
            <thead>
              <tr>
                <th>Kanal</th>
                <th>Typ</th>
                <th>Klemme</th>
                <th>Anschluss</th>
                <th>Reserve</th>
                <th>Belegung</th>
                {editable ? <th>Aktion</th> : null}
              </tr>
            </thead>
            <tbody>
              {unit.channels.slice(start, start + perPage).map((c, local) => {
                const i = start + local,
                  old = previous.get(c.id),
                  state = balance.states[index]?.[i] ?? "invalid";
                const ordinal = String(i + 1);
                const problems = errors.filter((e) => e.channelIndex === i);
                const id = prefix + c.id;
                const targetDirty =
                  (c.target ? pointKey(c.target) : null) !==
                  (old?.target ? pointKey(old.target) : null);
                const changed =
                  !old ||
                  old.kind !== c.kind ||
                  old.code !== c.code ||
                  old.terminal !== c.terminal ||
                  old.connection !== c.connection ||
                  old.reserve !== c.reserve ||
                  targetDirty;
                function input(key: "code" | "terminal" | "connection", title: string) {
                  if (!editable) {
                    return (
                      <span className={key === "connection" ? undefined : "il-mono"}>
                        {c[key] || "offen"}
                      </span>
                    );
                  }
                  const invalid = problems.some((e) =>
                    key === "terminal"
                      ? e.code === "TERMINAL"
                      : key === "code" && e.code === "CHANNEL",
                  );
                  return (
                    <InlineInput
                      aria-invalid={invalid}
                      aria-describedby={invalid ? id : undefined}
                      className={key === "connection" ? undefined : "il-mono"}
                      aria-label={title + " " + ordinal}
                      value={c[key]}
                      dirty={old?.[key] !== c[key]}
                      maxLength={100}
                      onChange={(e) => change(i, { ...c, [key]: e.target.value })}
                    />
                  );
                }
                return (
                  <Fragment key={c.id}>
                    <tr data-state={state} data-dirty={changed && editable}>
                      <td>{input("code", "Kanal")}</td>
                      <td className="il-mono" data-dirty={editable && old?.kind !== c.kind}>
                        {editable && !c.target ? (
                          <select
                            className="il-select il-mono"
                            value={c.kind}
                            aria-label={"Typ " + ordinal}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (isOneOf(HW_POINTS, v)) {
                                change(i, { ...c, kind: v });
                              }
                            }}
                          >
                            {HW_POINTS.map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          c.kind
                        )}
                      </td>
                      <td>{input("terminal", "Klemme")}</td>
                      <td>{input("connection", "Anschluss")}</td>
                      <td data-dirty={editable && old?.reserve !== c.reserve}>
                        {editable ? (
                          <Toggle
                            label={"Reserve " + ordinal}
                            checked={c.reserve}
                            disabled={Boolean(c.target)}
                            onChange={(e) => change(i, { ...c, reserve: e.currentTarget.checked })}
                          />
                        ) : c.reserve ? (
                          "Ja"
                        ) : (
                          "Nein"
                        )}
                      </td>
                      <td data-dirty={targetDirty && editable}>
                        <span className="app-eng-badge">{stateLabel[state]}</span>
                        {problems.length ? (
                          <p className="il-field-error" id={id}>
                            {problems.map((e) => issueTitles[e.code]).join(" ")}
                          </p>
                        ) : null}
                        {c.target ? (
                          <div className="il-mono">{pointText(c.target, names)}</div>
                        ) : null}
                      </td>
                      {editable ? (
                        <td>
                          <div className="app-eng-actions">
                            {c.target ? (
                              <Button
                                size="sm"
                                aria-describedby={problems.length ? id : undefined}
                                aria-invalid={problems.some(
                                  (e) => !["TERMINAL", "CHANNEL"].includes(e.code),
                                )}
                                id={id + "-action"}
                                aria-label={"Belegung lösen " + ordinal}
                                onClick={() => change(i, { ...c, target: null })}
                              >
                                Lösen
                              </Button>
                            ) : (
                              <>
                                {!c.reserve ? (
                                  <Button
                                    size="sm"
                                    aria-label={"Punkt wählen " + ordinal}
                                    aria-expanded={pick === c.id}
                                    onClick={() => select(pick === c.id ? undefined : c.id)}
                                  >
                                    Punkt wählen
                                  </Button>
                                ) : null}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={"Kanal entfernen " + ordinal}
                                  onClick={() =>
                                    update({
                                      ...unit,
                                      channels: unit.channels.filter((_, n) => n !== i),
                                    })
                                  }
                                >
                                  Entfernen
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                    {editable && pick === c.id && !c.reserve && !c.target ? (
                      <tr>
                        <td colSpan={7}>
                          <div className="app-eng-stack app-eng-empty">
                            <div className="app-eng-heading">
                              <strong>
                                Punkt zuweisen · {c.kind} · Kanal {c.code}
                              </strong>
                              <Button size="sm" onClick={() => select(undefined)}>
                                Abbrechen
                              </Button>
                            </div>
                            {plan.expiredPoints.length ? (
                              <p>
                                Entfallene Belegungen zuerst lösen und speichern. Danach lassen sich
                                die wieder verfügbaren Punkte neu wählen.
                              </p>
                            ) : null}
                            <HardwarePoints
                              plan={plan}
                              assigned={new Set([...balance.assigned, ...plan.expiredPoints])}
                              pick={{
                                kind: c.kind,
                                choose: (point) => {
                                  change(i, { ...c, target: point });
                                  select(undefined);
                                  requestAnimationFrame(() =>
                                    document.getElementById(id + "-action")?.focus(),
                                  );
                                },
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <span>{unit.channels.length} Kanäle</span>
          {unit.channels.length > perPage ? (
            <>
              <Button size="sm" disabled={!current} onClick={() => setPage(current - 1)}>
                Zurück
              </Button>
              Seite {current + 1}
              <Button
                size="sm"
                disabled={start + perPage >= unit.channels.length}
                onClick={() => setPage(current + 1)}
              >
                Weiter
              </Button>
            </>
          ) : null}
        </div>
        {editable && !unit.channels.some((c) => c.target) ? (
          <Button size="sm" variant="ghost" onClick={remove}>
            Modul entfernen
          </Button>
        ) : null}
      </div>
    </div>
  );
}
