import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import { api, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";
import type { ControllerScope } from "./hardware-queries.ts";
import { controllerParams } from "./hardware-queries.ts";
const path = "/controllers/{controllerId}/handovers";
export type Handover = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
export type FrozenHandover =
  paths[typeof path]["post"]["responses"][201]["content"]["application/json"];
type Options = NonNullable<paths[typeof path]["get"]["parameters"]["query"]>;
export const handoverKey = (tenantId: string) => [...structureKey(tenantId), "handovers"] as const;
export const handoverQuery = (s: ControllerScope, query: Options = {}) =>
  queryOptions({
    queryKey: [...handoverKey(s.tenantId), s.controllerId, query.target, query.before, query],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(path, { params: { ...controllerParams(s), query }, signal })),
  });
export async function saveHandover(
  s: ControllerScope,
  body: paths[typeof path]["post"]["requestBody"]["content"]["application/json"],
) {
  return unwrap(await api.POST(path, { params: controllerParams(s), body }));
}
