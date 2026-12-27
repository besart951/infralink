import { bindFunctionTarget, functionTargetText, sameFunctionTarget } from "@infralink/domain";
import type {
  FunctionBlock,
  FunctionItem,
  FunctionDevice,
  FunctionTarget,
} from "@infralink/domain";
import { Button, Field, SearchInput, Tag } from "../../design-system/index.ts";

export type FunctionPick = { id: string; deviceId: string; pointId: string; query: string };
type TargetProps = {
  devices: Array<FunctionDevice>;
  target: FunctionTarget | null;
  point: boolean;
  label: string;
  choose: (target: FunctionTarget | null) => void;
  editable: boolean;
  dirty: boolean;
  pick: FunctionPick | undefined;
  setPick: (p: FunctionPick | undefined) => void;
  id: string;
};
function Reference({
  devices,
  target,
  label,
  point,
  choose,
  editable,
  dirty,
  pick,
  setPick,
  id,
}: TargetProps) {
  const active = pick?.id === id ? pick : undefined;
  const device = active && devices.find((d) => d.id === active.deviceId);
  const candidate =
    device && active
      ? bindFunctionTarget([device], device.id, point ? active.pointId : null)
      : null;
  const current = target && bindFunctionTarget(devices, target.deviceId, target.point?.id ?? null);
  const stale = !sameFunctionTarget(target, current);
  const result = active
    ? devices.filter((d) => d.name.toLowerCase().includes(active.query.trim().toLowerCase()))
    : [];
  return (
    <div className="app-eng-stack app-eng-reference" data-dirty={dirty}>
      <div className="app-eng-heading">
        <div className="app-eng-stack">
          <strong>
            {label} · {point ? "Gerät und Datenpunkt" : "Feldgerät"}
          </strong>
          <p className="il-mono">{functionTargetText(target)}</p>
          {stale ? (
            <p className="il-field-error" role="alert">
              Bezug nicht mehr aktuell. Erneut bestätigen oder lösen.
            </p>
          ) : null}
        </div>
        {editable && !active ? (
          <div className="app-eng-actions">
            <Button
              disabled={Boolean(pick)}
              onClick={() =>
                setPick({
                  id,
                  deviceId: current?.deviceId ?? "",
                  pointId: current?.point?.id ?? "",
                  query: current?.deviceName ?? "",
                })
              }
            >
              {target ? "Bezug prüfen" : "Bezug wählen"}
            </Button>
            {target ? (
              <Button disabled={Boolean(pick)} onClick={() => choose(null)}>
                Bezug lösen
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {active && editable ? (
        <div className="app-eng-stack">
          <SearchInput
            label="Feldgerät suchen"
            placeholder="Gerätename oder Ausschnitt"
            value={active.query}
            onChange={(e) =>
              setPick({ ...active, query: e.target.value, deviceId: "", pointId: "" })
            }
          />
          <div className="app-eng-fields">
            <Field
              label="Feldgerät"
              value={active.deviceId}
              options={[
                { label: "Gerät wählen", value: "" },
                ...result.slice(0, 40).map((d) => ({ value: d.id, label: d.name })),
              ]}
              hint={
                result.length > 40
                  ? "40 von " + result.length + " Treffern. Suche eingrenzen."
                  : !result.length
                    ? "Keine Treffer. Suchbegriff ändern."
                    : undefined
              }
              onChange={(e) => setPick({ ...active, deviceId: e.target.value, pointId: "" })}
            />
            {point && device ? (
              <Field
                label="Datenpunkt"
                options={[
                  { label: "Datenpunkt wählen", value: "" },
                  ...device.points.map((p) => ({ value: p.id, label: p.name })),
                ]}
                value={active.pointId}
                onChange={(e) => setPick({ ...active, pointId: e.target.value })}
              />
            ) : null}
          </div>
          {candidate ? <p className="il-mono">{functionTargetText(candidate)}</p> : null}
          <div className="app-eng-actions">
            <Button
              disabled={!candidate}
              onClick={() => {
                if (candidate) {
                  choose(candidate);
                  setPick(undefined);
                }
              }}
            >
              Bezug bestätigen
            </Button>
            <Button onClick={() => setPick(undefined)}>Auswahl abbrechen</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type Props = {
  block: FunctionBlock;
  item: FunctionItem;
  original: FunctionItem | undefined;
  editable: boolean;
  devices: Array<FunctionDevice>;
  change: (next: FunctionItem) => void;
  remove: () => void;
  pick: FunctionPick | undefined;
  setPick: (value: FunctionPick | undefined) => void;
};
export function FunctionEditor({
  block,
  item,
  original,
  editable,
  devices,
  change,
  remove,
  pick,
  setPick,
}: Props) {
  const { text, parameters, references, checks, source } = block.definition;
  return (
    <section aria-label="Ausgewählte Funktion" className="app-eng-stack">
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>{block.definition.name}</strong>
          <Tag>Fassung v{block.version}</Tag>
        </div>
        {editable ? (
          <Button variant="ghost" disabled={Boolean(pick)} onClick={remove}>
            Aus Beschrieb entfernen
          </Button>
        ) : null}
      </div>
      <p>Fachquelle · {source}</p>
      {editable ? (
        <Field
          maxLength={8000}
          label="Projekttext"
          value={item.text}
          dirty={original?.text !== item.text}
          onMultilineChange={(value) => change({ ...item, text: value })}
        />
      ) : (
        <p className="app-eng-prose">{item.text || "Beschreibung offen"}</p>
      )}
      {item.text !== text ? (
        <details>
          <summary>Abweichung von der Freigabe anzeigen</summary>
          <p className="app-eng-prose">{text}</p>
          {editable ? (
            <Button onClick={() => change({ ...item, text })}>Freigegebenen Text verwenden</Button>
          ) : null}
        </details>
      ) : null}
      {parameters.length ? (
        <div className="app-eng-fields">
          {parameters.map(({ id, label, unit }, i) => {
            const value = item.parameters[i]?.value ?? "";
            const title = unit ? label + " (" + unit + ")" : label;
            const changed = value !== original?.parameters[i]?.value;
            return editable ? (
              <Field
                key={id}
                label={title}
                value={value}
                maxLength={150}
                hint={!value.trim() ? "Offen" : changed ? "Geändert" : undefined}
                onChange={(e) =>
                  change({
                    ...item,
                    parameters: item.parameters.map((p) =>
                      p.id === id ? { id, value: e.target.value } : p,
                    ),
                  })
                }
              />
            ) : (
              <p key={id}>
                {title} · {value || "Offen"}
              </p>
            );
          })}
        </div>
      ) : null}
      {references.map(({ id, label, point }, i) => {
        const target = item.references[i]?.target ?? null;
        return (
          <Reference
            key={id}
            id={id}
            label={label}
            point={point}
            devices={devices}
            target={target}
            editable={editable}
            dirty={editable && !sameFunctionTarget(target, original?.references[i]?.target ?? null)}
            pick={pick}
            setPick={setPick}
            choose={(selected) =>
              change({
                ...item,
                references: item.references.map((r) =>
                  r.id === id ? { id, target: selected } : r,
                ),
              })
            }
          />
        );
      })}
      <details open>
        <summary>Prüfschritte ({checks.length})</summary>
        <ol>
          {checks.map((c) => (
            <li key={c.id}>
              <p className="app-eng-prose">{c.action}</p>
              <p className="app-eng-prose">Erwartet · {c.expected}</p>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
