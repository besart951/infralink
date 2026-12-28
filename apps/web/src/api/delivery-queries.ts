import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import type { InstanceScope } from "./instance-queries.ts";
import { reviewKey } from "./review-queries.ts";
import { downloadBlob } from "../exports/download.ts";

const header = (scope: InstanceScope) => tenantHeader(scope.tenantId);
const route = ({ controllerId }: InstanceScope) => ({ id: controllerId });
export const deliveryKey = (scope: InstanceScope) =>
  [...reviewKey(scope.tenantId, scope.controllerId), "ede"] as const;

async function overview(scope: InstanceScope) {
  return unwrap(
    await api.GET("/controllers/{id}/ede", {
      params: { header: header(scope), path: route(scope) },
    }),
  );
}
export type DeliveryOverview = Awaited<ReturnType<typeof overview>>;
export type DeliveryHeader = DeliveryOverview["deliveries"][number];

export const deliveriesQuery = (scope: InstanceScope) =>
  queryOptions({
    queryKey: deliveryKey(scope),
    queryFn: () => overview(scope),
  });

export const deliveryQuery = (
  scope: InstanceScope,
  version: number,
  offset: number,
  limit: number,
) =>
  queryOptions({
    queryKey: [...deliveryKey(scope), version, offset, limit],
    queryFn: async () =>
      unwrap(
        await api.GET("/controllers/{id}/ede/{version}", {
          params: {
            header: header(scope),
            path: { ...route(scope), version },
            query: { offset, limit },
          },
        }),
      ),
  });

export async function prepareEde(scope: InstanceScope, previous: number) {
  return unwrap(
    await api.POST("/controllers/{id}/ede", {
      params: { header: header(scope), path: route(scope) },
      body: { previous },
    }),
  );
}
export async function approveEde(scope: InstanceScope, entry: DeliveryHeader) {
  return unwrap(
    await api.POST("/controllers/{id}/ede/{version}/release", {
      params: { header: header(scope), path: { ...route(scope), version: entry.version } },
      body: { confirm: true, checksum: entry.checksum },
    }),
  );
}
export async function downloadEde(scope: InstanceScope, entry: DeliveryHeader) {
  const blob = unwrap(
    await api.GET("/controllers/{id}/ede/{version}/file", {
      params: { header: header(scope), path: { ...route(scope), version: entry.version } },
      parseAs: "blob",
    }),
  );
  downloadBlob(blob, "EDE_" + entry.controller + "_Stand_" + entry.version + ".zip");
}
