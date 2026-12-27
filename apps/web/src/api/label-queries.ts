import type { paths } from "@infralink/api-client";
import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";
const route = "/controllers/{controllerId}/label-profiles";
export type ProfileScope = { tenantId: string; controllerId: string };
type Endpoints = paths[typeof route];
export type ProfileList = Endpoints["get"]["responses"][200]["content"]["application/json"];
export type PublishProfile = Endpoints["post"]["requestBody"]["content"]["application/json"];
const params = ({ tenantId, controllerId }: ProfileScope) => ({
  path: { controllerId },
  header: tenantHeader(tenantId),
});
export const labelKey = (tenantId: string) =>
  [...structureKey(tenantId), "label-profiles"] as const;
export function profilesQuery(scope: ProfileScope) {
  return queryOptions({
    queryKey: [...labelKey(scope.tenantId), scope.controllerId],
    queryFn: async ({ signal }) => unwrap(await api.GET(route, { signal, params: params(scope) })),
  });
}
export async function publishProfile(scope: ProfileScope, body: PublishProfile) {
  return unwrap(await api.POST(route, { body, params: params(scope) }));
}
