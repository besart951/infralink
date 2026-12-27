import type { paths } from "@infralink/api-client";
import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { devicesKey } from "./device-queries.ts";

const path = "/controllers/{controllerId}/hardware";
const history = "/controllers/{controllerId}/hardware/history";
const revision = "/controllers/{controllerId}/hardware/history/{version}";
export type ControllerScope = { tenantId: string; controllerId: string };
export type Wiring = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
export type ModuleInput = Wiring["modules"][number];
export type ChannelInput = ModuleInput["channels"][number];
export const controllerParams = ({ tenantId, controllerId }: ControllerScope) => ({
  path: { controllerId },
  header: tenantHeader(tenantId),
});
export const hardwareKey = (s: ControllerScope) =>
  [...devicesKey(s.tenantId, s.controllerId), "hardware"] as const;
export const wiringQuery = (s: ControllerScope, version?: number) =>
  queryOptions({
    queryKey: [...hardwareKey(s), "plan", version ?? "current"],
    queryFn: async ({ signal }) =>
      version === undefined
        ? unwrap(await api.GET(path, { params: controllerParams(s), signal }))
        : unwrap(
            await api.GET(revision, {
              params: {
                header: tenantHeader(s.tenantId),
                path: { controllerId: s.controllerId, version },
              },
              signal,
            }),
          ),
    gcTime: 0,
  });
export const wiringHistory = (s: ControllerScope) =>
  queryOptions({
    queryKey: [...hardwareKey(s), "history"],
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(history, { params: controllerParams(s), signal })),
    gcTime: 0,
  });
export async function saveWiring(
  s: ControllerScope,
  body: paths[typeof path]["put"]["requestBody"]["content"]["application/json"],
) {
  return unwrap(await api.PUT(path, { params: controllerParams(s), body }));
}
