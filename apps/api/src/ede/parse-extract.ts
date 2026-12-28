import { z } from "zod";
import { apiError } from "../http/api-error.ts";

/** JSON.parse verwirft bei identischen Schlüsseln alle bis auf den letzten Wert.
 * Die Syntax ist bereits geprüft. Pro Objekt die dekodierten Schlüssel vergleichen,
 * auch bei Unicode-Escapes. Literale in Zeichenketten bleiben unberührt. */
function hasDuplicateKeys(json: string) {
  const stack: Array<Set<string>> = [];
  for (const token of json.matchAll(/("(?:[^"\\]|\\.)*")\s*(:)?|[{}]/gu)) {
    if (token[0] === "{") {
      stack.push(new Set());
    } else if (token[0] === "}") {
      stack.pop();
    } else if (token[2] && token[1]) {
      const keys = stack.at(-1);
      const key: unknown = JSON.parse(token[1]);
      if (!keys || typeof key !== "string" || keys.has(key)) {
        return true;
      }
      keys.add(key);
    }
  }
  return false;
}

/** T-32 · UTF-8 und eindeutige Felder auch bei Metadaten und Entscheidungen verlangen. */
export function parseExtract<T>(schema: z.ZodType<T>, data: string | Buffer, message: string): T {
  let json: string;
  let value: unknown;
  try {
    json = typeof data === "string" ? data : new TextDecoder("utf-8", { fatal: true }).decode(data);
    value = JSON.parse(json);
  } catch {
    throw apiError(422, "INVALID_INPUT", message);
  }
  if (hasDuplicateKeys(json)) {
    throw apiError(
      422,
      "INVALID_INPUT",
      "Die JSON-Daten enthalten einen doppelten Feldnamen. Bitte den Auszug und die Angaben prüfen.",
    );
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    throw apiError(422, "INVALID_INPUT", message);
  }
  return result.data;
}
