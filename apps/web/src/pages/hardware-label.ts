import { HW_POINTS } from "@infralink/domain";
import type { HwPointCounts } from "@infralink/domain";

export function hardwareLabel(counts: HwPointCounts) {
  return HW_POINTS.filter((k) => counts[k])
    .map((k) => counts[k] + " " + k)
    .join(" · ");
}
