import type { PilotAction } from "@infralink/domain";
import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import type { ProjectScope } from "./plan-queries.ts";
import { api, tenantHeader, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";

const path = "/projects/{id}/pilots";
type PilotBody = paths[typeof path]["post"]["requestBody"]["content"]["application/json"];
const params = ({ tenantId, projectId }: ProjectScope) => ({
  header: tenantHeader(tenantId),
  path: { id: projectId },
});
export const pilotsQuery = (scope: ProjectScope, userId: string) =>
  queryOptions({
    queryKey: [...structureKey(scope.tenantId), "pilots", scope.projectId, userId],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => unwrap(await api.GET(path, { params: params(scope), signal })),
  });

export async function savePilot(
  scope: ProjectScope,
  code: string,
  version: number,
  action: PilotAction,
) {
  const body: PilotBody = {
    code,
    version,
    action:
      action.kind === "start"
        ? {
            ...action,
            contacts: [...action.contacts],
            target: { ...action.target, controllers: [...action.target.controllers] },
          }
        : action.kind === "assessment"
          ? { ...action, areas: [...action.areas] }
          : action,
  };
  return unwrap(await api.POST(path, { params: params(scope), body }));
}
