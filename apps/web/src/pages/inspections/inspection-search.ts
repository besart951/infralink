import { INSPECTION_KINDS, INSPECTION_OUTCOMES, isOneOf } from "@infralink/domain";
import type { Filter } from "./InspectionFilters.tsx";
type Search = {
  handoverId?: string;
  cases?: string;
  term?: string;
  result?: string;
  category?: string;
  offset?: number;
};
export function inspectionSearch(value: {
  readonly handoverId?: unknown;
  readonly cases?: unknown;
  readonly term?: unknown;
  readonly result?: unknown;
  readonly category?: unknown;
  readonly offset?: unknown;
}) {
  const { term, result, category, offset } = value;
  const query: Search = {};
  if (typeof value.handoverId === "string" && /^[a-f0-9-]{36}$/i.test(value.handoverId)) {
    query.handoverId = value.handoverId;
  }
  if (
    typeof value.cases === "string" &&
    ["open", "blocked", "late", "resolved"].includes(value.cases)
  ) {
    query.cases = value.cases;
  }
  if ((typeof term === "string" || typeof term === "number") && String(term)) {
    query.term = String(term).slice(0, 160);
  }
  if (typeof result === "string" && (result === "open" || isOneOf(INSPECTION_OUTCOMES, result))) {
    query.result = result;
  }
  if (typeof category === "string" && isOneOf(INSPECTION_KINDS, category)) {
    query.category = category;
  }
  if (typeof offset === "number" && Number.isSafeInteger(offset) && offset > 0) {
    query.offset = offset;
  }
  return query;
}
export function filterQuery({ q, state, kind, offset }: Filter) {
  return inspectionSearch({ term: q, result: state, category: kind, offset });
}
