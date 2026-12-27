import { centralFlows, HW_POINTS, planNumber } from "@infralink/domain";
import type { RevisionChoice, RevisionField, Schematic, PlanPosition } from "@infralink/domain";
import { Button, Field, Tag } from "../../design-system/index.ts";
import { itemCount } from "./plan-edit.ts";
import { useState } from "react";
import { describeValue } from "./plan-review.ts";

function display(field: RevisionField, text: string | undefined) {
  if (text === undefined) {
    return "Nicht erfasst";
  }
  if (!text) {
    return "Offen";
  }
  if (field.key.endsWith(":point") || field.key.endsWith(":outline")) {
    return describeValue(field.key, text, {});
  }
  return text;
}

import type { PlanData } from "../../api/plan-queries.ts";
function Values({
  original,
  prior,
  revision,
  incoming,
}: {
  original: string;
  prior: string;
  revision: string;
  incoming?: string;
}) {
  return (
    <dl className="rev-values">
      <div>
        <dt>Frühere Quelle</dt>
        <dd>{original}</dd>
      </div>
      <div>
        <dt>Bearbeitung</dt>
        <dd>{prior}</dd>
      </div>
      <div>
        <dt>Neue Revision</dt>
        <dd>{revision}</dd>
        {incoming !== undefined ? (
          <>
            <dt>Ursprüngliche Quelle im Zielplan</dt>
            <dd>{incoming}</dd>
          </>
        ) : null}
      </div>
    </dl>
  );
}
export function Affected({
  link,
  label,
}: {
  link: PlanData["links"][number] | undefined;
  label: string;
}) {
  if (!link) {
    return null;
  }
  const { device } = link;
  if (!device) {
    return <Tag>{label} · Gerät nicht verfügbar</Tag>;
  }
  return (
    <details className="rev-changes">
      <summary>
        {label} · {device.name} · {itemCount(device.objects.length, "Objekt")}
      </summary>
      {device.objects.map((o) => (
        <p key={o.id}>
          {o.objectName} · {o.description} ·{" "}
          {HW_POINTS.map((k) => k + " " + o.hwPoints[k]).join(" / ")}
        </p>
      ))}
    </details>
  );
}
type FieldProps = {
  field: RevisionField;
  choice: RevisionChoice | undefined;
  choose: (entry: RevisionChoice) => void;
};
export function FieldResolution({ field, choice, choose }: FieldProps) {
  const { label, custom, key, conflict } = field;
  const selection = choice?.select ?? (field.preselected ? "prior" : "");
  return (
    <section className="rev-field">
      <div className="plan-actions">
        <strong>{label}</strong>
        {conflict ? <Tag>{choice && !field.invalid ? "Entscheid erfasst" : "Konflikt"}</Tag> : null}
      </div>
      <Values
        original={display(field, field.original)}
        prior={display(field, field.prior)}
        revision={display(field, field.revision)}
        incoming={field.incoming === undefined ? undefined : display(field, field.incoming)}
      />
      <div className="rev-pair">
        <Field
          label={"Entscheid für " + label}
          value={selection}
          options={[
            ...(!selection ? [{ value: "", label: "Bitte entscheiden …" }] : []),
            { value: "prior", label: "Bearbeitung beibehalten" },
            { value: "revision", label: "Neue Revision übernehmen" },
            ...(custom ? [{ value: "custom", label: "Eigener Wert" }] : []),
          ]}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "custom") {
              choose({ key, select: v, value: "" });
            } else if (v === "prior" || v === "revision") {
              choose({ key, select: v });
            }
          }}
        />
        {selection === "custom" ? (
          <Field
            label={"Eigener Wert für " + label}
            maxLength={2000}
            error={
              field.invalid
                ? "Bitte eine gültige Menge eingeben oder das Feld für «offen» leeren."
                : undefined
            }
            value={choice?.value ?? ""}
            inputMode={custom === "number" ? "decimal" : undefined}
            onChange={(e) => choose({ key, select: "custom", value: e.target.value })}
          />
        ) : null}
      </div>
    </section>
  );
}
export function positionTitle(p: PlanPosition, i: number) {
  return planNumber(i) + " · " + (p.bmk ? p.bmk + " · " : "") + p.label + " · Seite " + p.page;
}
function positionDetails(p: PlanPosition, d: Schematic) {
  const zone = d.zones.find((z) => z.id === p.zoneId);
  return [
    p.label,
    p.bmk || "Ohne Plan-BMK",
    zone?.name ?? "Ohne Zone",
    p.signal,
    p.communication,
    HW_POINTS.filter((k) => p.estimate[k] !== null)
      .map((k) => k + " " + p.estimate[k])
      .join(" / "),
    p.note,
    "Seite " +
      p.page +
      " · X " +
      (p.x * 100).toFixed(1) +
      " % · Y " +
      (p.y * 100).toFixed(1) +
      " %",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function PositionValues({
  left,
  right,
  prior,
  current,
  source,
  incoming,
}: {
  left: Schematic;
  right: Schematic;
  prior: string;
  current: string | undefined;
  source: Schematic | null;
  incoming: Schematic | null;
}) {
  const a = left.positions.find((p) => p.id === prior),
    b = right.positions.find((p) => p.id === current),
    o = source?.positions.find((p) => p.id === prior);
  const initial = incoming?.positions.find((v) => v.id === current);
  const revision = b ? positionDetails(b, right) : "Kein Ziel gewählt";
  const from =
    initial && incoming ? positionDetails(initial, incoming) : b ? "Manuell ergänzt" : undefined;
  return (
    <Values
      original={source && o ? positionDetails(o, source) : "Nicht erfasst"}
      prior={a ? positionDetails(a, left) : "–"}
      revision={revision}
      incoming={from === revision ? undefined : from}
    />
  );
}
function overview(d: Schematic) {
  const values = new Map<string, string>();
  d.pages.forEach((p, i) => {
    const flow = centralFlows(p.capacity);
    values.set(
      "Seite " + (i + 1),
      [flow.supply ?? "offen", flow.extract ?? "offen"].join(" / ") + " m³/h " + p.note,
    );
  });
  const roomNames = new Map(d.rooms.map((r) => [r.id, r.name]));
  function add(key: string, v: string) {
    values.set(key, values.has(key) ? values.get(key) + " · " + v : v);
  }
  for (const r of d.rooms) {
    add(
      "Raum " + r.name + " · S. " + r.page,
      [r.supply ?? "offen", r.extract ?? "offen"].join(" / ") + " m³/h",
    );
  }
  for (const z of d.zones) {
    add("Regelzone " + z.name, z.roomId ? (roomNames.get(z.roomId) ?? "offen") : "Ohne Raum");
  }
  return values;
}
export function AreaChanges({ left, right }: { left: Schematic; right: Schematic }) {
  const old = overview(left),
    next = overview(right),
    keys = [...new Set([...old.keys(), ...next.keys()])].filter((k) => old.get(k) !== next.get(k));
  const [limit, setLimit] = useState(20);
  return (
    <details className="rev-changes">
      <summary>Seiten, Räume und Regelzonen · {itemCount(keys.length, "Unterschied")}</summary>
      <p>Zuluft / Abluft nach Name und Seite</p>
      {keys.slice(0, limit).map((k) => (
        <p key={k}>
          <strong>{k}</strong> · {old.get(k) ?? "–"} → {next.get(k) ?? "–"}
        </p>
      ))}
      {keys.length > limit ? (
        <Button size="sm" onClick={() => setLimit(limit + 20)}>
          Weitere Unterschiede
        </Button>
      ) : null}
    </details>
  );
}
