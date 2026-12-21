/** FA-201, FA-208, FA-708. Bei einer binären Zuordnung können parallele
 * Änderungen desselben Eintrags nur auf denselben Zielwert führen. */
export function mergeSelection(
  initial: ReadonlyArray<string>,
  selected: ReadonlySet<string>,
  current: ReadonlyArray<string>,
  occupied: ReadonlyArray<string> = [],
): ReadonlySet<string> {
  const merged = new Set(current);
  for (const id of selected) {
    if (!initial.includes(id)) {
      merged.add(id);
    }
  }
  for (const id of initial) {
    if (!selected.has(id) && !occupied.includes(id)) {
      merged.delete(id);
    }
  }
  return merged;
}
