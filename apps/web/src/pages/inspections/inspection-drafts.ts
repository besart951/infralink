import { requiresInspectionNote } from "@infralink/domain";
import type { InspectionEntry, InspectionItem, InspectionOutcome } from "@infralink/domain";
import type { SaveRequest } from "../../api/inspection-queries.ts";
export type Draft = {
  item: InspectionItem;
  previous: number;
  outcome: InspectionOutcome | "";
  note: string;
  jpeg: string | null;
};
export function reviewDrafts(drafts: Array<Draft>, entries: ReadonlyArray<InspectionEntry>) {
  const latest = new Map(entries.map((e) => [e.key, e]));
  const conflicts: Array<{ draft: Draft; current: InspectionEntry }> = [];
  let invalid: Draft | undefined;
  const changes: SaveRequest["changes"] = [];
  let photoSize = 0;
  for (const draft of drafts) {
    const {
      item: { key },
      previous,
      outcome,
      note,
      jpeg,
    } = draft;
    const current = latest.get(key);
    if (current && previous !== current.version) {
      conflicts.push({ draft, current });
    }
    photoSize += jpeg?.length ?? 0;
    if (!outcome || (requiresInspectionNote(outcome) && !note.trim())) {
      invalid ??= draft;
    } else {
      changes.push({ key, previous, outcome, note: note.trim(), jpeg });
    }
  }
  const tooLarge = photoSize > 11 * 1024 * 1024;
  return {
    fields: drafts.reduce(
      (sum, d) => sum + Number(!!d.outcome) + Number(!!d.note) + Number(!!d.jpeg),
      0,
    ),
    invalid,
    conflicts,
    tooLarge,
    changes: conflicts.length || invalid || tooLarge ? [] : changes,
  };
}
