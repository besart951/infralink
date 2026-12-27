/** FA-817 · Bibliothek ohne Projektwerte. Identitäten bleiben über Fassungen hinweg erhalten. */
type NamedField = { id: string; label: string };
export type FunctionDefinition = {
  name: string;
  source: string;
  text: string;
  parameters: Array<NamedField & { unit: string }>;
  references: Array<NamedField & { point: boolean }>;
  checks: Array<{ id: string; action: string; expected: string }>;
};
export type FunctionBlock = {
  id: string;
  familyId: string;
  version: number;
  definition: FunctionDefinition;
};
type FunctionObject = { id: string; version: number; name: string };
export type FunctionDevice = FunctionObject & { points: Array<FunctionObject> };
export type FunctionTarget = {
  deviceId: string;
  deviceName: string;
  deviceVersion: number;
  point: FunctionObject | null;
};
export type FunctionItem = {
  id: string;
  blockId: string;
  text: string;
  parameters: Array<{ id: string; value: string }>;
  references: Array<{ id: string; target: FunctionTarget | null }>;
};
export function applyFunctionBlock(block: FunctionBlock, id: string): FunctionItem {
  const { text, parameters, references } = block.definition;
  return {
    id,
    blockId: block.id,
    text,
    parameters: parameters.map((p) => ({ id: p.id, value: "" })),
    references: references.map((r) => ({ id: r.id, target: null })),
  };
}
export function bindFunctionTarget(
  devices: ReadonlyArray<FunctionDevice>,
  deviceId: string,
  pointId: string | null,
): FunctionTarget | null {
  const d = devices.find((x) => x.id === deviceId);
  if (!d) {
    return null;
  }
  const point = pointId === null ? null : d.points.find((o) => o.id === pointId);
  if (point === undefined) {
    return null;
  }
  return { deviceId: d.id, deviceName: d.name, deviceVersion: d.version, point };
}
export function sameFunctionTarget(a: FunctionTarget | null, b: FunctionTarget | null) {
  return (
    a === b ||
    Boolean(
      a &&
      b &&
      a.deviceId === b.deviceId &&
      a.deviceVersion === b.deviceVersion &&
      a.deviceName === b.deviceName &&
      a.point?.id === b.point?.id &&
      a.point?.name === b.point?.name &&
      a.point?.version === b.point?.version,
    )
  );
}
export function functionTargetText(t: FunctionTarget | null) {
  if (!t) {
    return "Offen";
  }
  return (
    t.deviceName +
    " (v" +
    t.deviceVersion +
    ")" +
    (t.point ? " / " + t.point.name + " (v" + t.point.version + ")" : "")
  );
}
type Identified = { id: string };
function sameKeys(expected: ReadonlyArray<Identified>, actual: ReadonlyArray<Identified>) {
  return (
    expected.length === actual.length && expected.every((field, i) => field.id === actual[i]?.id)
  );
}
export function validFunctionBlock(def: FunctionDefinition) {
  const fields = [...def.parameters, ...def.references];
  const ids = [...fields, ...def.checks].map((x) => x.id);

  return Boolean(
    def.name.trim() &&
    def.source.trim() &&
    def.text.trim() &&
    def.checks.length &&
    def.checks.every((c) => c.action.trim() && c.expected.trim()) &&
    fields.every((f) => !functionLabelError(fields, f)) &&
    new Set(ids).size === ids.length,
  );
}
type FunctionProblem = "BLOCK" | "STRUCTURE" | "STALE_TARGET";
export function validateFunction(
  items: ReadonlyArray<FunctionItem>,
  blocks: ReadonlyArray<FunctionBlock>,
  devices: ReadonlyArray<FunctionDevice>,
) {
  const errors = new Set<FunctionProblem>();
  if (new Set(items.map((x) => x.id)).size !== items.length) {
    errors.add("STRUCTURE");
  }
  const library = new Map(blocks.map((b) => [b.id, b.definition]));
  for (const item of items) {
    const def = library.get(item.blockId);
    if (!def) {
      errors.add("BLOCK");
      continue;
    }
    if (!sameKeys(def.parameters, item.parameters) || !sameKeys(def.references, item.references)) {
      errors.add("STRUCTURE");
      continue;
    }
    for (const [index, ref] of item.references.entries()) {
      const t = ref.target;
      if (
        t &&
        (Boolean(t.point) !== def.references[index]?.point ||
          !sameFunctionTarget(t, bindFunctionTarget(devices, t.deviceId, t.point?.id ?? null)))
      ) {
        errors.add("STALE_TARGET");
      }
    }
  }
  return [...errors];
}

type SectionField = { identity: string; key: string; label: string; value: string; open: boolean };
export type FunctionSection = {
  id: string;
  name: string;
  fields: Array<SectionField>;
  open: Array<string>;
};

/** Dieselbe Gliederung für Anzeige, Vergleich, Word, PDF und SPS-Übergabe. */
export function functionSections(
  items: ReadonlyArray<FunctionItem>,
  blocks: ReadonlyArray<FunctionBlock>,
): Array<FunctionSection> {
  const releases = new Map(blocks.map((b) => [b.id, b]));
  return items.map((item) => {
    const block = releases.get(item.blockId);
    const def = block?.definition;
    const fields: Array<SectionField> = [];
    function add(key: string, label: string, value: string | undefined, identity = "") {
      const open = !value?.trim();
      fields.push({ key, identity, label, value: value?.trim() || "Offen", open });
    }
    add("edition", "Freigabe", block ? block.definition.name + " v" + block.version : undefined);
    add("source", "Fachquelle", def?.source);
    add("text", "Beschreibung", item.text);
    for (const param of def?.parameters ?? []) {
      const value = item.parameters.find((p) => p.id === param.id)?.value.trim();
      add(
        "p/" + param.id,
        param.label,
        value ? [value, param.unit].filter(Boolean).join(" ") : undefined,
      );
    }
    for (const ref of def?.references ?? []) {
      const target = item.references.find((r) => r.id === ref.id)?.target;
      add(
        "r/" + ref.id,
        ref.label,
        target ? functionTargetText(target) : undefined,
        target ? [target.deviceId, target.point?.id].join("/") : "",
      );
    }
    for (const [index, check] of (def?.checks ?? []).entries()) {
      add("a/" + check.id, "Prüfschritt " + (index + 1), check.action);
      add("e/" + check.id, "Erwartetes Ergebnis " + (index + 1), check.expected);
    }
    return {
      id: item.id,
      name: def?.name ?? "Freigabe fehlt",
      fields,
      open: fields.flatMap((f) => (f.open ? [f.label] : [])),
    };
  });
}

function indexed(sections: ReadonlyArray<FunctionSection>) {
  return new Map(
    sections.flatMap((section, i) =>
      section.fields.map(
        (field) =>
          [section.id + "/" + field.key, { ...field, name: i + 1 + ". " + section.name }] as const,
      ),
    ),
  );
}
export function functionChanges(
  a: ReadonlyArray<FunctionSection>,
  b: ReadonlyArray<FunctionSection>,
) {
  const from = indexed(a),
    to = indexed(b);
  const result: Array<{ key: string; name: string; label: string; before: string; after: string }> =
    [];
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const left = from.get(key),
      right = to.get(key),
      field = right ?? left;
    if (
      field &&
      (left?.identity !== right?.identity ||
        left?.value !== right?.value ||
        left?.label !== right?.label ||
        left?.open !== right?.open)
    ) {
      result.push({
        key,
        name: field.name,
        label: field.label,
        before: left?.value ?? "–",
        after:
          left && right && left.value === right.value && left.identity !== right.identity
            ? right.value + " (Ziel ersetzt)"
            : (right?.value ?? "–"),
      });
    }
  }
  return result;
}

export function hasNewerBlock(blocks: ReadonlyArray<FunctionBlock>, selected: FunctionBlock) {
  return blocks.some((b) => b.familyId === selected.familyId && b.version > selected.version);
}
export function functionLabelError(fields: ReadonlyArray<NamedField>, selected: NamedField) {
  const label = selected.label.trim().toLowerCase();
  if (!label) {
    return "Bitte eine Bezeichnung eingeben.";
  }
  return fields.some((f) => f.id !== selected.id && f.label.trim().toLowerCase() === label)
    ? "Bezeichnung bereits vergeben. Andere Bezeichnung wählen."
    : undefined;
}
