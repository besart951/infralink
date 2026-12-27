import { z } from "zod";

const manifest = z.object({
  entries: z
    .array(
      z.object({
        idx: z.int().nonnegative(),
        when: z.int().positive(),
        tag: z.string().regex(/^\d{4}_[a-zA-Z0-9_-]+$/),
      }),
    )
    .min(1),
});

/** T-31. Der Migrator selbst verwendet die Reihenfolge, aber weder Index noch Dateinummer. */
export function validJournal(input: unknown, sqlFiles: ReadonlyArray<string>) {
  const data = manifest.safeParse(input);
  if (!data.success || data.data.entries.length !== sqlFiles.length) {
    return false;
  }
  const names = new Set(sqlFiles);
  return data.data.entries.every(
    ({ idx, when, tag }, i, entries) =>
      idx === i &&
      tag.startsWith(String(i).padStart(4, "0") + "_") &&
      when > (entries[i - 1]?.when ?? 0) &&
      names.has(tag + ".sql"),
  );
}
