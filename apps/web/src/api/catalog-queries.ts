import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";

/** Schlüssel aller Katalogdaten eines Mandanten; nach Änderungen gemeinsam ungültig machen. */
export function catalogKey(tenantId: string) {
  return ["tenant", tenantId, "catalog"] as const;
}

function projectQuery(projectId: string | undefined) {
  return projectId === undefined ? {} : { projectId };
}

/** Neueste veröffentlichte Version mit Inhalt (FA-555); `null`, solange keine veröffentlicht ist. */
async function fetchCurrent(tenantId: string) {
  const outcome = await api.GET("/catalog", { params: { header: tenantHeader(tenantId) } });
  return outcome.response.status === 404 ? null : unwrap(outcome);
}

export type CatalogDto = NonNullable<Awaited<ReturnType<typeof fetchCurrent>>>;
export type TemplateDto = CatalogDto["templates"][number];

export const currentCatalogQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "current"],
    queryFn: async () => fetchCurrent(tenantId),
    staleTime: 5 * 60_000,
  });

async function fetchVersions(tenantId: string) {
  return unwrap(await api.GET("/catalog-versions", { params: { header: tenantHeader(tenantId) } }));
}

export type CatalogVersionDto = Awaited<ReturnType<typeof fetchVersions>>[number];

export const catalogVersionsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "versions"],
    queryFn: async () => fetchVersions(tenantId),
  });

export const catalogVersionQuery = (tenantId: string, versionId: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "version", versionId],
    queryFn: async () =>
      unwrap(
        await api.GET("/catalog-versions/{id}", {
          params: { path: { id: versionId }, header: tenantHeader(tenantId) },
        }),
      ),
  });

/** Feldgeräte mit älterer Vorlagenversion (FA-405). */
export const outdatedQuery = (tenantId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "outdated", projectId ?? "alle"],
    queryFn: async () =>
      unwrap(
        await api.GET("/catalog/outdated", {
          params: { header: tenantHeader(tenantId), query: projectQuery(projectId) },
        }),
      ),
  });

/** Liste «Ersatz nötig» (FA-404). */
export const replacementsQuery = (tenantId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "replacements", projectId ?? "alle"],
    queryFn: async () =>
      unwrap(
        await api.GET("/catalog/replacements", {
          params: { header: tenantHeader(tenantId), query: projectQuery(projectId) },
        }),
      ),
  });

async function fetchRequests(tenantId: string) {
  return unwrap(await api.GET("/b4-requests", { params: { header: tenantHeader(tenantId) } }));
}

export type B4RequestDto = Awaited<ReturnType<typeof fetchRequests>>[number];

export const b4RequestsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...catalogKey(tenantId), "b4-requests"],
    queryFn: async () => fetchRequests(tenantId),
  });
