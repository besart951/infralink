import type { BacnetObjectType, Responsibility } from "@infralink/domain";
import { BACNET_OBJECT_TYPES, isOneOf, RESPONSIBILITIES } from "@infralink/domain";

/** Nur bekannte Filter aus geteilten Links übernehmen (FA-552). */
export type ControllerSearch = {
  readonly q?: string;
  readonly typ?: BacnetObjectType;
  readonly plantId?: string;
  readonly responsibility?: Responsibility;
  readonly deviation?: true;
  readonly errors?: true;
};

export function parseControllerSearch(search: {
  readonly q?: unknown;
  readonly typ?: unknown;
  readonly plantId?: unknown;
  readonly responsibility?: unknown;
  readonly deviation?: unknown;
  readonly errors?: unknown;
}): ControllerSearch {
  const { q, typ, plantId, responsibility, deviation, errors } = search;
  const result: { -readonly [K in keyof ControllerSearch]: ControllerSearch[K] } = {};
  if (typeof q === "string" && q !== "") {
    result.q = q;
  }
  if (typeof typ === "string" && isOneOf(BACNET_OBJECT_TYPES, typ)) {
    result.typ = typ;
  }
  if (
    typeof plantId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(plantId)
  ) {
    result.plantId = plantId;
  }
  if (typeof responsibility === "string" && isOneOf(RESPONSIBILITIES, responsibility)) {
    result.responsibility = responsibility;
  }
  if (deviation === true) {
    result.deviation = true;
  }
  if (errors === true) {
    result.errors = true;
  }
  return result;
}
