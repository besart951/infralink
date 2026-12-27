import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import { api, tenantHeader, unwrap } from "./client.ts";
import { controllerParams } from "./hardware-queries.ts";
import type { ControllerScope } from "./hardware-queries.ts";
import { devicesKey } from "./device-queries.ts";
const path = "/controllers/{controllerId}/functions";
const block = "/controllers/{controllerId}/functions/blocks";
const history = "/controllers/{controllerId}/functions/history/{version}";
export type Functions = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
export type Report = NonNullable<Functions["report"]>;
type Publish = paths[typeof block]["post"]["requestBody"]["content"]["application/json"];
type Save = paths[typeof path]["put"]["requestBody"]["content"]["application/json"];
export const functionsKey = (s: ControllerScope) =>
  [...devicesKey(s.tenantId, s.controllerId), "functions"] as const;
export const functionsQuery = (s: ControllerScope) =>
  queryOptions({
    queryKey: [...functionsKey(s), "list"],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(path, { params: controllerParams(s), signal })),
  });
export const reportQuery = (
  s: ControllerScope,
  projectId: string | undefined,
  version: number | undefined,
) =>
  queryOptions({
    queryKey: [...functionsKey(s), projectId, version],
    gcTime: 0,
    enabled: version !== undefined && projectId !== undefined,
    queryFn: async ({ signal }) => {
      if (!version) {
        throw new Error("Stand fehlt.");
      }
      const data = unwrap(
        await api.GET(history, {
          params: {
            path: { controllerId: s.controllerId, version },
            header: tenantHeader(s.tenantId),
          },
          signal,
        }),
      );
      if (data.projectId !== projectId) {
        throw new Error("Projekt geändert.");
      }
      return data;
    },
  });
export const saveReport = async (s: ControllerScope, body: Save) =>
  unwrap(await api.PUT(path, { params: controllerParams(s), body }));
export const publishBlock = async (s: ControllerScope, body: Publish) =>
  unwrap(await api.POST(block, { params: controllerParams(s), body }));
