import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import { api, unwrap } from "./client.ts";
import { controllerParams } from "./hardware-queries.ts";
import type { ControllerScope } from "./hardware-queries.ts";
import { handoverKey } from "./handover-queries.ts";
const list = "/controllers/{controllerId}/inspections";
const item = "/controllers/{controllerId}/inspections/{handoverId}";
const photos = "/controllers/{controllerId}/inspections/{handoverId}/photos/{photoId}";
type Get = paths[typeof item]["get"];
type Query = NonNullable<Get["parameters"]["query"]>;
export type InspectionView = Get["responses"][200]["content"]["application/json"];
export type SaveRequest = paths[typeof item]["post"]["requestBody"]["content"]["application/json"];
export type Protocol = ControllerScope & { handoverId: string };
const params = (s: Protocol) => ({
  ...controllerParams(s),
  path: { controllerId: s.controllerId, handoverId: s.handoverId },
});
export const inspectionKey = (s: ControllerScope) =>
  [...handoverKey(s.tenantId), s.controllerId, "inspections"] as const;
export const sourcesQuery = (s: ControllerScope) =>
  queryOptions({
    queryKey: [...inspectionKey(s), "sources"],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(list, { params: controllerParams(s), signal })),
  });
export const inspectionsQuery = (s: Protocol, query: Query) =>
  queryOptions({
    queryKey: [...inspectionKey(s), s.handoverId, query],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(item, { params: { ...params(s), query }, signal })),
  });
export const photoQuery = (s: Protocol, photoId: string) =>
  queryOptions({
    queryKey: [...inspectionKey(s), s.handoverId, "photo", photoId],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET(photos, {
          params: { ...params(s), path: { ...params(s).path, photoId } },
          signal,
        }),
      ),
  });
export const saveInspection = async (s: Protocol, body: SaveRequest) =>
  unwrap(await api.POST(item, { params: params(s), body }));
