import { readFile, rename, writeFile } from "node:fs/promises";
import { z } from "zod";
import { alertChange, observation } from "./monitor.ts";
import type { Observation } from "./monitor.ts";

export async function readOptional(file: string) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

const state = z.strictObject({ down: z.boolean(), pending: z.array(observation) });

/** Ein Monitor pro Messvolume. Erst den Übergang sichern, dann in zeitlicher Reihenfolge zustellen. */
export async function dispatchAlerts(
  file: string,
  sample: Observation,
  send: (event: Observation) => Promise<void>,
) {
  const raw = await readOptional(file);
  const current: z.infer<typeof state> =
    raw === "" || raw === "down" || raw === "up"
      ? { down: raw === "down", pending: [] }
      : state.parse(JSON.parse(raw));
  const save = async () => {
    await writeFile(file + ".tmp", JSON.stringify(current), { mode: 0o600, flush: true });
    await rename(file + ".tmp", file);
  };
  const change = alertChange(current.down, sample);
  if (change !== undefined) {
    current.down = change === "down";
    current.pending.push(sample);
    await save();
  }
  while (current.pending[0] !== undefined) {
    await send(current.pending[0]);
    current.pending.shift();
    await save();
  }
}
