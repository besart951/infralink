import type { ComparisonMode } from "@infralink/domain";
import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { deliveryKey } from "./delivery-queries.ts";
import type { InstanceScope } from "./instance-queries.ts";

const params = ({ tenantId, controllerId }: InstanceScope, version: number) => ({
  header: tenantHeader(tenantId),
  path: { id: controllerId, version },
});

export const comparisons = (scope: InstanceScope, version: number) =>
  queryOptions({
    queryKey: [...deliveryKey(scope), version, "gms"],
    queryFn: async () =>
      unwrap(
        await api.GET("/controllers/{id}/ede/{version}/gms", { params: params(scope, version) }),
      ),
  });

// FA-825 · Weder die Datei noch die Rohwerte der Vorschau gehören in den Query- oder Mutation-Cache.
function upload(file: File, decision?: string) {
  const form = new FormData();
  form.append("file", file);
  if (decision !== undefined) {
    form.append("decision", decision);
  }
  return () => form;
}

export async function checkGms(scope: InstanceScope, version: number, file: File, offset: number) {
  return unwrap(
    await api.POST("/controllers/{id}/ede/{version}/gms/preview", {
      params: { ...params(scope, version), query: { offset } },
      body: { file: "" },
      bodySerializer: upload(file),
    }),
  );
}
export type GmsPreview = Awaited<ReturnType<typeof checkGms>>;
type Evidence = {
  readonly reference: string;
  readonly fingerprint: string;
  readonly confirm: true;
} & (
  | { readonly mode: Extract<ComparisonMode, "local"> }
  | { readonly mode: Extract<ComparisonMode, "integrator">; readonly protocol: true }
);
export async function recordGms(
  scope: InstanceScope,
  version: number,
  file: File,
  decision: Evidence,
) {
  const value = JSON.stringify(decision);
  return unwrap(
    await api.POST("/controllers/{id}/ede/{version}/gms", {
      params: params(scope, version),
      body: { file: "", decision: value },
      bodySerializer: upload(file, value),
    }),
  );
}
