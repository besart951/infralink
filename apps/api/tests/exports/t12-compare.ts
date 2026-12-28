import { compareGms } from "@infralink/domain";
import { z } from "zod";

import { gmsExtract } from "../../src/ede/gms.schemas.ts";

// T-12 · Nur AAA für den internen Abnahmetest. Auch ein leeres Ziel weist einen Fehlbestand aus.
const snapshot = gmsExtract.extend({ controller: z.literal("AAA") });

/** Für das anonymisierte Protokoll nur Anzahlen ausgeben, auch bei Abweichungen. */
export function compareT12(expected: unknown, actual: unknown) {
  const left = snapshot.safeParse(expected);
  const right = snapshot.safeParse(actual);
  if (!left.success || !right.success) {
    return { ok: false, error: !left.success ? "INVALID_SOURCE" : "INVALID_TARGET" } as const;
  }
  const result = compareGms(left.data, right.data);
  return result.ok ? result.value.summary : ({ ok: false, error: result.error } as const);
}
