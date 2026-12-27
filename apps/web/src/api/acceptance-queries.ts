import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import type { ControllerScope } from "./hardware-queries.ts";
import { controllerParams } from "./hardware-queries.ts";
import { api, unwrap } from "./client.ts";
import { handoverKey } from "./handover-queries.ts";

const path = "/controllers/{controllerId}/acceptance";
type Endpoint = paths[typeof path];
type Options = NonNullable<Endpoint["get"]["parameters"]["query"]>;
export type AcceptanceView = Endpoint["get"]["responses"][200]["content"]["application/json"];
export type DecisionInput = Endpoint["post"]["requestBody"]["content"]["application/json"];
export type CaseLine = AcceptanceView["items"][number];
export const acceptanceKey = (scope: ControllerScope) =>
  [...handoverKey(scope.tenantId), scope.controllerId, "acceptance"] as const;
export const acceptanceQuery = (scope: ControllerScope, query: Options = {}) =>
  queryOptions({
    queryKey: [...acceptanceKey(scope), query],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(path, { params: { ...controllerParams(scope), query }, signal })),
  });
export const saveDecision = async (scope: ControllerScope, body: DecisionInput) =>
  unwrap(await api.POST(path, { params: controllerParams(scope), body }));
