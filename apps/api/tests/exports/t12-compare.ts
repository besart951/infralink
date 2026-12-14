import { BACNET_OBJECT_TYPES, MAX_DEVICE_INSTANCE } from "@infralink/domain";
import { z } from "zod";

// T-12: internes Vergleichsformat für zwei unabhängig erstellte Auszüge. Kein EDE-Dateiformat.
const instance = z.int().min(0).max(MAX_DEVICE_INSTANCE);
const snapshot = z.strictObject({
  controller: z.literal("AAA"),
  deviceInstance: instance,
  objects: z
    .array(
      z.strictObject({
        type: z.enum(BACNET_OBJECT_TYPES),
        instanceNumber: instance,
        objectName: z.string().regex(/\S/),
        stateTexts: z.array(z.string()),
        unitCode: z.int().nonnegative().nullable(),
      }),
    )
    .min(1),
});

type Entry = z.infer<typeof snapshot>["objects"][number];

function index(input: unknown) {
  const parsed = snapshot.safeParse(input);
  if (!parsed.success) {
    return undefined;
  }
  const entries = new Map<string, Entry>();
  const names = new Set<string>();
  for (const row of parsed.data.objects) {
    const key = row.type + "/" + row.instanceNumber;
    if (entries.has(key) || names.has(row.objectName)) {
      return undefined;
    }
    entries.set(key, row);
    names.add(row.objectName);
  }
  return { device: parsed.data.deviceInstance, entries };
}

/** Für das anonymisierte Protokoll nur Anzahlen ausgeben, auch bei Abweichungen. */
export function compareT12(expected: unknown, actual: unknown) {
  const left = index(expected);
  const right = index(actual);
  if (!left || !right) {
    return { ok: false, error: !left ? "INVALID_SOURCE" : "INVALID_TARGET" } as const;
  }
  if (left.device !== right.device) {
    return { ok: false, error: "DEVICE_MISMATCH" } as const;
  }
  let missing = 0;
  let names = 0;
  let stateTexts = 0;
  let units = 0;
  for (const [key, row] of left.entries) {
    const other = right.entries.get(key);
    if (!other) {
      missing += 1;
      continue;
    }
    if (row.objectName !== other.objectName) {
      names += 1;
    }
    if (row.unitCode !== other.unitCode) {
      units += 1;
    }
    if (
      row.stateTexts.length !== other.stateTexts.length ||
      row.stateTexts.some((text, i) => text !== other.stateTexts[i])
    ) {
      stateTexts += 1;
    }
  }
  const extra = right.entries.size - (left.entries.size - missing);
  return {
    ok: missing + extra + names + stateTexts + units === 0,
    expected: left.entries.size,
    actual: right.entries.size,
    missing,
    extra,
    names,
    stateTexts,
    units,
  };
}
