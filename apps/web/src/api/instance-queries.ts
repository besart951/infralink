import type { InstanceChoice, InstanceOrigin } from "@infralink/domain";
import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { devicesKey } from "./device-queries.ts";

export type InstanceScope = { readonly tenantId: string; readonly controllerId: string };
const params = ({ tenantId, controllerId }: InstanceScope) => ({
  header: tenantHeader(tenantId),
  path: { id: controllerId },
});

export const instancesQuery = (scope: InstanceScope) =>
  queryOptions({
    queryKey: [...devicesKey(scope.tenantId, scope.controllerId), "instances"],
    queryFn: async () =>
      unwrap(await api.GET("/controllers/{id}/instances", { params: params(scope) })),
  });

export const instanceHistoryQuery = ({ tenantId, controllerId }: InstanceScope, version: number) =>
  queryOptions({
    queryKey: [...devicesKey(tenantId, controllerId), "instances", version],
    queryFn: async () =>
      unwrap(
        await api.GET("/controllers/{id}/instances/{version}", {
          params: { header: tenantHeader(tenantId), path: { id: controllerId, version } },
        }),
      ),
  });

export type InstanceSource = {
  readonly file: File;
  readonly kind: InstanceOrigin;
  readonly revision: string;
  readonly confirmed: true;
};

function upload({ file, kind, revision, confirmed }: InstanceSource) {
  const form = new FormData();
  const source = JSON.stringify({ kind, revision, confirmed });
  form.append("file", file);
  form.append("source", source);
  return { form, body: { file: "", source } };
}

export async function previewInstances(scope: InstanceScope, source: InstanceSource) {
  const { form, body } = upload(source);
  return unwrap(
    await api.POST("/controllers/{id}/instances/preview", {
      params: params(scope),
      body,
      bodySerializer: () => form,
    }),
  );
}
export type InstancePreview = Awaited<ReturnType<typeof previewInstances>>;

export async function applyInstances(
  scope: InstanceScope,
  source: InstanceSource,
  fingerprint: string,
  choice: InstanceChoice,
) {
  const { form, body } = upload(source);
  const decision = JSON.stringify({ fingerprint, choice });
  form.append("decision", decision);
  return unwrap(
    await api.POST("/controllers/{id}/instances/apply", {
      params: params(scope),
      body: { ...body, decision },
      bodySerializer: () => form,
    }),
  );
}
