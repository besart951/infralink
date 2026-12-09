import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { devicesKey } from "./device-queries.ts";

/**
 * Prüfen, Freigeben und Revisionen eines Controllers (Pflichtenheft 2.4, 4.7). Unter den Feldgeräten, damit eine
 * Änderung an Geräten oder Objekten Befunde und Abweichungen neu lädt.
 */
export function reviewKey(tenantId: string, controllerId: string) {
  return [...devicesKey(tenantId, controllerId), "review"] as const;
}

async function fetchState(tenantId: string, controllerId: string) {
  return unwrap(
    await api.GET("/controllers/{id}/review", {
      params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
    }),
  );
}

export type ReviewStateDto = Awaited<ReturnType<typeof fetchState>>;
export type FindingDto = ReviewStateDto["findings"][number];
export type DeviationDto = ReviewStateDto["deviations"][number];

export const reviewStateQuery = (tenantId: string, controllerId: string) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "state"],
    queryFn: async () => fetchState(tenantId, controllerId),
  });

async function fetchComments(tenantId: string, controllerId: string) {
  return unwrap(
    await api.GET("/controllers/{id}/comments", {
      params: { path: { id: controllerId }, header: tenantHeader(tenantId) },
    }),
  );
}

export type CommentDto = Awaited<ReturnType<typeof fetchComments>>[number];

export const commentsQuery = (tenantId: string, controllerId: string) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "comments"],
    queryFn: async () => fetchComments(tenantId, controllerId),
  });

export type HistoryTarget =
  | { readonly kind: "controller"; readonly id: string }
  | { readonly kind: "field-device"; readonly id: string }
  | { readonly kind: "object"; readonly id: string };

async function fetchHistory(tenantId: string, target: HistoryTarget) {
  const params = { params: { path: { id: target.id }, header: tenantHeader(tenantId) } };
  switch (target.kind) {
    case "controller":
      return unwrap(await api.GET("/controllers/{id}/history", params));
    case "field-device":
      return unwrap(await api.GET("/field-devices/{id}/history", params));
    case "object":
      return unwrap(await api.GET("/bacnet-objects/{id}/history", params));
    default:
      return target satisfies never;
  }
}

export const historyQuery = (tenantId: string, controllerId: string, target: HistoryTarget) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "history", target.kind, target.id],
    queryFn: async () => fetchHistory(tenantId, target),
  });

async function fetchComparison(tenantId: string, from: string, to: string | undefined) {
  return unwrap(
    await api.GET("/revisions/{id}/compare", {
      params: { path: { id: from }, header: tenantHeader(tenantId), query: { to } },
    }),
  );
}

export type ComparisonDto = Awaited<ReturnType<typeof fetchComparison>>;

/** Revision gegen Revision oder ohne `to` gegen den aktuellen Stand (FA-703). */
export const comparisonQuery = (
  tenantId: string,
  controllerId: string,
  from: string,
  to: string | undefined,
) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "compare", from, to ?? "current"],
    queryFn: async () => fetchComparison(tenantId, from, to),
  });
