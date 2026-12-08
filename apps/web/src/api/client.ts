import { createApiClient } from "@infralink/api-client";
import { API_URL } from "../config.ts";
import { ApiProblemError, toProblem } from "./problem.ts";

/** Cookie der Sitzung mitsenden (Better Auth, ADR 0003). */
function withCredentials(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: "include" });
}

/** Der generierte Client; Endpunkte im Mandantenkontext verlangen den Header `x-tenant-id` typisiert (ADR 0003). */
export const api = createApiClient(API_URL, withCredentials);

/** Header für Endpunkte im Mandantenkontext. */
export function tenantHeader(tenantId: string) {
  return { "x-tenant-id": tenantId };
}

type Outcome<T> = { readonly data?: T; readonly error?: unknown; readonly response: Response };

/** Ergebnis des Clients für TanStack Query: Daten oder ein geworfenes `ApiProblemError`. */
export function unwrap<T>(outcome: Outcome<T>): T {
  if (!outcome.response.ok || outcome.data === undefined) {
    throw new ApiProblemError(toProblem(outcome.response.status, outcome.error));
  }
  return outcome.data;
}
