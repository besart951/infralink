import { replaceEqualDeep } from "@tanstack/react-query";
/** FA-708 · Erst eine ausdrückliche Wahl löst ein gleichzeitig geändertes Feld. */
export type Decisions = Readonly<Record<string, "mine" | "theirs">>;
export type FieldConflict = { key: string; title: string; mine: string; theirs: string };
type Row = { id: string };
type Triple<T> = { base: T; mine: T; theirs: T };
function identical(a: unknown, b: unknown) {
  return a === b || replaceEqualDeep(a, b) === a;
}
function describe(input: unknown): string {
  if (input === undefined) {
    return "Entfernt";
  }
  if (typeof input === "boolean") {
    return input ? "Ja" : "Nein";
  }
  return input === null || input === "" ? "Leer" : String(input);
}

export function compareFields(decisions: Decisions) {
  const conflicts: Array<FieldConflict> = [];
  let fields = 0;
  function field<T>(
    key: string,
    title: string,
    { base, mine, theirs }: Triple<T>,
    render: (v: T) => string = describe,
  ): T {
    if (identical(mine, base)) {
      return theirs;
    }
    fields++;
    if (identical(theirs, base) || identical(mine, theirs)) {
      return mine;
    }
    conflicts.push({ key, title, mine: render(mine), theirs: render(theirs) });
    return decisions[key] === "theirs" ? theirs : mine;
  }
  function rows<T extends Row>(
    prefix: string,
    list: Triple<Array<T>>,
    label: (row: T) => string,
    format: (row: T) => string,
    combine: (key: string, items: Triple<T>) => T,
    insertedFields?: (row: T) => number,
  ): Array<T> {
    const lookup = (items: Array<T>) => new Map(items.map((x) => [x.id, x]));
    const base = lookup(list.base),
      mine = lookup(list.mine),
      theirs = lookup(list.theirs);
    const result: Array<T> = [];
    const ids = new Set([...theirs.keys(), ...mine.keys(), ...base.keys()]);
    for (const id of ids) {
      const before = base.get(id),
        left = mine.get(id),
        right = theirs.get(id);
      const row = before ?? left ?? right;
      if (!row) {
        continue;
      }
      const key = prefix + "/" + id;
      if (!before && left && insertedFields) {
        fields += Math.max(0, insertedFields(left) - 1);
      }
      const merged =
        before && left && right
          ? combine(key, { base: before, mine: left, theirs: right })
          : field(key, label(row), { base: before, mine: left, theirs: right }, (r) =>
              r ? format(r) : "Entfernt",
            );
      if (merged) {
        result.push(merged);
      }
    }
    return result;
  }
  return {
    rows,
    field,
    summary: () => ({
      fields,
      conflicts,
      pending: conflicts.filter((c) => !decisions[c.key]).length,
    }),
  };
}
