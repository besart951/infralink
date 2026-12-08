import createClient from "openapi-fetch";
import type { paths } from "./schema.ts";

export type { paths } from "./schema.ts";

/**
 * Typisierter Client für die InfraLink-API, erzeugt aus der OpenAPI-Beschreibung (ADR 0002).
 * Das Frontend spricht nur über diesen Client mit dem Backend.
 */
export function createApiClient(baseUrl: string, fetchImplementation?: typeof fetch) {
  if (fetchImplementation === undefined) {
    return createClient<paths>({ baseUrl });
  }
  return createClient<paths>({ baseUrl, fetch: fetchImplementation });
}

export type ApiClient = ReturnType<typeof createApiClient>;
