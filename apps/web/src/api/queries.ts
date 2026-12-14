import type { QueryClient } from "@tanstack/react-query";
import { queryOptions } from "@tanstack/react-query";
import { authClient } from "../auth/auth-client.ts";
import { api, tenantHeader, unwrap } from "./client.ts";
import { ApiProblemError, toProblem } from "./problem.ts";

type Session = typeof authClient.$Infer.Session;

function sameSession(expected: Session, current: Session | null | undefined) {
  return expected.user.id === current?.user.id && expected.session.id === current.session.id;
}

/** Sitzung von Better Auth; `null`, wenn niemand angemeldet ist. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ client, queryKey, signal }) => {
    const { data, error } = await authClient.getSession({
      fetchOptions: { signal, cache: "no-store" },
    });
    if (error) {
      if (error.status === 401 && !client.getQueryData(queryKey)) {
        return null;
      }
      // Bei einem Netzfehler bleibt der letzte bestätigte Stand samt Entwurf erhalten.
      throw new ApiProblemError(toProblem(error.status, undefined));
    }
    const previous = client.getQueryData<typeof data>(queryKey);
    if (previous && !sameSession(previous, data)) {
      // Wie bei einer 401 den alten Arbeitsbereich verlassen, bevor das neue Konto Daten sieht.
      throw new ApiProblemError(toProblem(401, undefined));
    }
    return data ?? null;
  },
  staleTime: 60_000,
});

/** FA-554: Der Cookie kann sich in einem anderen Tab geändert haben. Vor der Übernahme frisch prüfen. */
export async function verifyDraftSession(
  client: QueryClient,
  expected: Session | null | undefined,
) {
  if (!expected || !sameSession(expected, client.getQueryData(sessionQuery.queryKey))) {
    throw new ApiProblemError(toProblem(401, undefined));
  }
  const current = await client.fetchQuery({ ...sessionQuery, staleTime: 0, retry: false });
  if (!sameSession(expected, current)) {
    throw new ApiProblemError(toProblem(401, undefined));
  }
}

/** Mandanten des angemeldeten Kontos (ADR 0003). */
export const tenantsQuery = queryOptions({
  queryKey: ["me", "tenants"],
  queryFn: async () => unwrap(await api.GET("/me/tenants")),
});

export const companiesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "companies"],
    queryFn: async () =>
      unwrap(await api.GET("/companies", { params: { header: tenantHeader(tenantId) } })),
  });

export const membersQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "members"],
    queryFn: async () =>
      unwrap(await api.GET("/members", { params: { header: tenantHeader(tenantId) } })),
  });
