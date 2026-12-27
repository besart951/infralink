import {
  LABEL_FIELDS,
  LABEL_SCOPES,
  labelIssues,
  allowsLabelDigits,
  isOneOf,
  renderDeviceLabel,
} from "@infralink/domain";
import type { LabelField } from "@infralink/domain";
import type { DeviceDetailDto } from "../../api/device-queries.ts";
import type { PublishProfile } from "../../api/label-queries.ts";
import { Button, Field, Toggle } from "../../design-system/index.ts";
import "./labels.css";

type Definition = PublishProfile["definition"];
type Part = Definition["parts"][number];
type Device = DeviceDetailDto["device"];
export const fields = {
  name: "Gerätename",
  systemPart: "Anlageteil",
  apparatus: "Apparat",
  position: "Position",
  plantCode: "Anlagenummer",
  roomNumber: "Raum-Nr.",
  textIndividual: "Individueller Text",
  bmk: "BMK",
  literal: "Fester Text",
} satisfies Record<LabelField, string>;
export const scopeTitle = {
  controller: "Diese SPS",
  project: "Projekt",
  tenant: "Gesamter Mandant",
} satisfies Record<Definition["scope"], string>;
const defaultPart: Part = { field: "name", before: "", literal: "", digits: 0, required: true };
export function newProfile(): Definition {
  return {
    name: "",
    purpose: "",
    scope: "controller",
    source: { title: "", revision: "", location: "" },
    parts: [defaultPart],
  };
}

export function LabelPreview({ device, parts }: { device: Device; parts: Array<Part> }) {
  const { text, missing } = renderDeviceLabel(device, parts);
  return (
    <div className="app-label-preview" role="status" aria-atomic="true">
      {missing.length ? (
        <span className="il-field-error">
          Pflichtwert fehlt · {missing.map((key) => fields[key]).join(", ")}
        </span>
      ) : null}
      <strong>{missing.length > 0 || !text ? "Beschriftung offen" : text}</strong>
    </div>
  );
}

function PartRow({
  part,
  index,
  count,
  change,
  remove,
  move,
}: {
  part: Part;
  index: number;
  count: number;
  change: (p: Part) => void;
  remove: () => void;
  move: (n: number) => void;
}) {
  const no = index + 1;
  return (
    <li className="app-label-part">
      <Field
        label={"Teil " + no}
        value={part.field}
        options={LABEL_FIELDS.map((value) => ({ value, label: fields[value] }))}
        onChange={(e) => {
          const field = e.target.value;
          if (isOneOf(LABEL_FIELDS, field)) {
            change({ ...part, field, literal: "", digits: 0 });
          }
        }}
      />
      {index > 0 ? (
        <Field
          label={"Trennzeichen " + no}
          mono
          value={part.before}
          maxLength={16}
          onChange={(e) => change({ ...part, before: e.target.value })}
        />
      ) : null}
      {allowsLabelDigits(part.field) ? (
        <Field
          label={"Stellen " + no}
          value={String(part.digits)}
          options={Array.from({ length: 13 }, (_, i) => ({
            value: String(i),
            label: i === 0 ? "Original" : String(i),
          }))}
          onChange={(e) => change({ ...part, digits: Number(e.target.value) })}
        />
      ) : null}
      {part.field === "literal" ? (
        <Field
          label={"Fester Text " + no}
          value={part.literal}
          required
          maxLength={120}
          onChange={(e) => change({ ...part, literal: e.target.value })}
        />
      ) : null}
      <label className="app-label-required">
        <Toggle
          label={"Pflichtwert " + no}
          checked={part.required}
          onChange={(e) => change({ ...part, required: e.currentTarget.checked })}
        />
        Pflicht
      </label>
      <div className="app-label-tools">
        <Button
          size="sm"
          aria-label={"Teil " + no + " nach oben"}
          disabled={index === 0}
          onClick={() => move(-1)}
        >
          ↑
        </Button>
        <Button
          size="sm"
          aria-label={"Teil " + no + " nach unten"}
          disabled={index === count - 1}
          onClick={() => move(1)}
        >
          ↓
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={"Teil " + no + " entfernen"}
          disabled={count === 1}
          onClick={remove}
        >
          Entfernen
        </Button>
      </div>
    </li>
  );
}
export function LabelEditor({
  definition: d,
  revise,
  project,
  device,
  update,
}: {
  definition: Definition;
  revise: boolean;
  project: string | null;
  device: Device;
  update: (d: Definition) => void;
}) {
  const change = (parts: Array<Part>) => update({ ...d, parts });
  const source = d.source;
  const errors = labelIssues(d);
  function problem(key: "name" | "purpose" | "title" | "revision" | "location", value: string) {
    const error = errors[key];
    return error && value !== "" ? { error } : {};
  }
  return (
    <div className="app-label-stack">
      {revise ? (
        <p>
          <strong>{d.name}</strong> · {d.purpose} · {scopeTitle[d.scope]}{" "}
          {d.scope === "project" ? project : ""}
        </p>
      ) : (
        <div className="app-label-fields">
          <Field
            label="Profilname"
            required
            value={d.name}
            {...problem("name", d.name)}
            maxLength={80}
            onChange={(e) => update({ ...d, name: e.target.value })}
          />
          <Field
            label="Zweck"
            required
            value={d.purpose}
            {...problem("purpose", d.purpose)}
            maxLength={120}
            onChange={(e) => update({ ...d, purpose: e.target.value })}
          />
          <Field
            label="Geltungsbereich"
            value={d.scope}
            options={LABEL_SCOPES.filter((key) => key !== "project" || project !== null).map(
              (value) => ({
                value,
                label: value === "project" ? "Projekt · " + project : scopeTitle[value],
              }),
            )}
            onChange={(e) => {
              const scope = e.target.value;
              if (isOneOf(LABEL_SCOPES, scope)) {
                update({ ...d, scope });
              }
            }}
          />
        </div>
      )}
      <div className="app-label-fields">
        <Field
          label="Richtlinie oder Liste"
          value={source.title}
          {...problem("title", source.title)}
          required
          maxLength={200}
          onChange={(e) => update({ ...d, source: { ...source, title: e.target.value } })}
        />
        <Field
          label="Ausgabestand"
          value={source.revision}
          {...problem("revision", source.revision)}
          required
          maxLength={80}
          onChange={(e) => update({ ...d, source: { ...source, revision: e.target.value } })}
        />
        <Field
          label="Seite oder Fundstelle"
          value={source.location}
          {...problem("location", source.location)}
          required
          maxLength={200}
          onChange={(e) => update({ ...d, source: { ...source, location: e.target.value } })}
        />
      </div>
      <div>
        <strong>Reihenfolge</strong>
        {errors.parts ? (
          <p className="il-field-error" role="alert">
            {errors.parts}
          </p>
        ) : null}
        <ol className="app-label-order">
          {d.parts.map((part, index) => (
            <PartRow
              key={index}
              index={index}
              part={part}
              count={d.parts.length}
              change={(p) => change(d.parts.map((r, i) => (i === index ? p : r)))}
              remove={() => change(d.parts.filter((_, i) => i !== index))}
              move={(n) => {
                const next = d.parts.filter((_, i) => i !== index);
                next.splice(index + n, 0, part);
                change(next);
              }}
            />
          ))}
        </ol>
        <Button
          size="sm"
          disabled={d.parts.length >= 24}
          onClick={() => change([...d.parts, { ...defaultPart }])}
        >
          Teil hinzufügen
        </Button>
      </div>
      <div>
        <p>Vorschau am gespeicherten Gerät · v{device.version}</p>
        <LabelPreview device={device} parts={d.parts} />
      </div>
    </div>
  );
}
