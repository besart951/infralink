import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";

/** Alle Prüfansichten eines Mandanten; Live-Ereignisse laden sie gezielt neu, nie bei Sperren (FA-707). */
export function reviewsKey(tenantId: string) {
  return ["tenant", tenantId, "review"] as const;
}

/**
 * Prüfen, Freigeben und Revisionen eines Controllers (Pflichtenheft 2.4, 4.7). Eigener Schlüssel ausserhalb der
 * Feldgeräte: der Stand prüft alle Objekte und soll nicht bei jeder Sperre neu laden (Review M9).
 */
export function reviewKey(tenantId: string, controllerId: string) {
  return [...reviewsKey(tenantId), controllerId] as const;
}

async function fetchState(tenantId: string, controllerId: string) {
  return unwrap(
    await api.GET("/controllers/{id}/review", {
      params: {
        path: { id: controllerId },
        header: tenantHeader(tenantId),
        query: { summary: true },
      },
    }),
  );
}

export type ReviewStateDto = Awaited<ReturnType<typeof fetchState>>;
export type FindingDto = ReviewStateDto["findings"][number];
export const REVIEW_PAGE_SIZE = 200;

async function fetchDeviations(
  tenantId: string,
  controllerId: string,
  onlyOpen: boolean,
  offset: number,
) {
  return unwrap(
    await api.GET("/controllers/{id}/deviations", {
      params: {
        path: { id: controllerId },
        header: tenantHeader(tenantId),
        query: { onlyOpen, offset, limit: REVIEW_PAGE_SIZE },
      },
    }),
  );
}

export type DeviationDto = Awaited<ReturnType<typeof fetchDeviations>>["rows"][number];

export const deviationPageQuery = (
  tenantId: string,
  controllerId: string,
  onlyOpen: boolean,
  offset: number,
) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "deviations", onlyOpen, offset],
    queryFn: async () => fetchDeviations(tenantId, controllerId, onlyOpen, offset),
  });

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

async function fetchComparison(
  tenantId: string,
  from: string,
  to: string | undefined,
  offset: number,
) {
  return unwrap(
    await api.GET("/revisions/{id}/compare", {
      params: {
        path: { id: from },
        header: tenantHeader(tenantId),
        query: { to, offset, limit: REVIEW_PAGE_SIZE },
      },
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
  offset = 0,
) =>
  queryOptions({
    queryKey: [...reviewKey(tenantId, controllerId), "compare", from, to ?? "current", offset],
    queryFn: async () => fetchComparison(tenantId, from, to, offset),
  });
