import { queryOptions } from "@tanstack/react-query";
import { authClient } from "../auth/auth-client.ts";
import { api, tenantHeader, unwrap } from "./client.ts";

/** Sitzung von Better Auth; `null`, wenn niemand angemeldet ist. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async () => {
    const { data } = await authClient.getSession();
    return data ?? null;
  },
  staleTime: 60_000,
});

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
