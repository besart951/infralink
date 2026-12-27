import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import type { PriceBook, OfferView } from "@infralink/domain";
import { api, unwrap } from "./client.ts";
import { projectParams } from "./material-queries.ts";
import { structureKey } from "./structure-queries.ts";
import type { ProjectScope } from "./plan-queries.ts";
const root = "/projects/{projectId}/costing";
const pathBook = "/projects/{projectId}/costing/prices/{id}";
const pathSaved = "/projects/{projectId}/costing/estimates/{id}";
const pathOffer = "/projects/{projectId}/costing/offers/{id}";
export type CommercialScope = ProjectScope & { userId: string; companyId: string };
export type Costing = paths[typeof root]["get"]["responses"][200]["content"]["application/json"];
export type Estimate =
  paths[typeof pathSaved]["get"]["responses"][200]["content"]["application/json"];
export type Offer = paths[typeof pathOffer]["get"]["responses"][200]["content"]["application/json"];
export type SaveCost = paths[typeof root]["put"]["requestBody"]["content"]["application/json"];
export type Proposal = {
  title: string;
  version: number;
  estimateId: string;
  detail: OfferView;
  baseId: string | null;
};
export const costKey = (s: CommercialScope) =>
  [...structureKey(s.tenantId), "costing", s.projectId, s.userId, s.companyId] as const;
const policy = { gcTime: 0, retry: false, staleTime: 0 } as const;
export const costingQuery = (s: CommercialScope) =>
  queryOptions({
    ...policy,
    queryKey: [...costKey(s), "overview"],
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(root, { params: projectParams(s), signal })),
  });
function params(s: CommercialScope, id: string) {
  return { ...projectParams(s), path: { projectId: s.projectId, id } };
}
export const loadBook = async (s: CommercialScope, id: string, signal?: AbortSignal) =>
  unwrap(await api.GET(pathBook, { params: params(s, id), signal }));
export const loadEstimate = async (s: CommercialScope, id: string, signal?: AbortSignal) =>
  unwrap(await api.GET(pathSaved, { params: params(s, id), signal }));
export const loadOffer = async (s: CommercialScope, id: string, signal?: AbortSignal) =>
  unwrap(await api.GET(pathOffer, { params: params(s, id), signal }));
export const bookQuery = (s: CommercialScope, id: string) =>
  queryOptions({
    ...policy,
    queryKey: [...costKey(s), "book", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => loadBook(s, id, signal),
  });
export const estimateQuery = (s: CommercialScope, id: string) =>
  queryOptions({
    ...policy,
    queryKey: [...costKey(s), "estimate", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => loadEstimate(s, id, signal),
  });
export const offerQuery = (s: CommercialScope, id: string) =>
  queryOptions({
    ...policy,
    queryKey: [...costKey(s), "offer", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => loadOffer(s, id, signal),
  });
export const sourceQuery = (s: CommercialScope, version: number) =>
  queryOptions({
    ...policy,
    queryKey: [...costKey(s), "material", version],
    enabled: version > 0,
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET("/projects/{projectId}/materials/history/{version}", {
          params: { ...projectParams(s), path: { projectId: s.projectId, version } },
          signal,
        }),
      ),
  });
export async function previewBook(s: CommercialScope, file: File) {
  const form = new FormData();
  form.set("file", file);
  return unwrap(
    await api.POST("/projects/{projectId}/costing/prices/preview", {
      params: projectParams(s),
      body: { file: "" },
      bodySerializer: () => form,
    }),
  );
}
export const publishBook = async (s: CommercialScope, version: number, definition: PriceBook) =>
  unwrap(
    await api.POST("/projects/{projectId}/costing/prices", {
      params: projectParams(s),
      body: { version, definition, firmId: s.companyId, confirmed: true },
    }),
  );
export const saveCost = async (s: CommercialScope, body: Omit<SaveCost, "firmId">) =>
  unwrap(await api.PUT(root, { params: projectParams(s), body: { ...body, firmId: s.companyId } }));
export const releaseOffer = async (s: CommercialScope, body: Proposal) =>
  unwrap(
    await api.POST("/projects/{projectId}/costing/offers", {
      params: projectParams(s),
      body: { ...body, firmId: s.companyId, confirmed: true },
    }),
  );
