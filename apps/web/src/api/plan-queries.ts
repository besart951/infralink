import type { paths } from "@infralink/api-client";
import type { Schematic } from "@infralink/domain";
import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";

export type ProjectScope = { readonly tenantId: string; readonly projectId: string };
export type PlanScope = ProjectScope & { readonly planId: string };
const plans = "/projects/{projectId}/schematics";
const plan = "/projects/{projectId}/schematics/{id}";
const confirm = "/projects/{projectId}/schematics/{id}/confirm";
type ConfirmBody = paths[typeof confirm]["post"]["requestBody"]["content"]["application/json"];

export function planKey({ tenantId, projectId }: ProjectScope) {
  return [...structureKey(tenantId), "schematics", projectId] as const;
}
const params = ({ tenantId, projectId, planId }: PlanScope) => ({
  path: { projectId, id: planId },
  header: tenantHeader(tenantId),
});

export function listQuery(scope: ProjectScope) {
  return queryOptions({
    queryKey: [...planKey(scope), "list"],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET(plans, {
          params: { path: { projectId: scope.projectId }, header: tenantHeader(scope.tenantId) },
          signal,
        }),
      ),
  });
}

async function readPlan(scope: PlanScope, signal?: AbortSignal) {
  return unwrap(await api.GET(plan, { params: params(scope), signal }));
}
export type PlanData = Awaited<ReturnType<typeof readPlan>>;
export type LinkedDevice = NonNullable<PlanData["links"][number]["device"]>;

export function planQuery(scope: PlanScope) {
  return queryOptions({
    // Geräteänderungen treffen auch die bestätigten I/O (FA-707).
    queryKey: [...planKey(scope), "devices", scope.planId],
    queryFn: ({ signal }) => readPlan(scope, signal),
    gcTime: 0,
  });
}

export async function original(scope: PlanScope, signal: AbortSignal) {
  return unwrap(
    await api.GET("/projects/{projectId}/schematics/{id}/file", {
      params: params(scope),
      signal,
      parseAs: "arrayBuffer",
    }),
  );
}

export async function uploadPlan(
  { tenantId, projectId }: ProjectScope,
  file: File,
  drawing: Schematic,
) {
  const form = new FormData();
  form.set("file", file);
  form.set("drawing", JSON.stringify(drawing));
  return unwrap(
    await api.POST(plans, {
      params: { path: { projectId }, header: tenantHeader(tenantId) },
      body: { file: "", drawing: "" },
      bodySerializer: () => form,
    }),
  );
}

export async function savePlan(scope: PlanScope, version: number, drawing: Schematic) {
  return unwrap(
    await api.PUT(plan, {
      params: params(scope),
      body: {
        version,
        drawing: {
          pages: [...drawing.pages],
          rooms: drawing.rooms.map((r) => ({ ...r, outline: [...r.outline] })),
          zones: [...drawing.zones],
          positions: [...drawing.positions],
        },
      },
    }),
  );
}

export async function confirmPosition(scope: PlanScope, body: ConfirmBody) {
  return unwrap(await api.POST(confirm, { params: params(scope), body }));
}

export async function unlinkPosition(scope: PlanScope, version: number, positionId: string) {
  return unwrap(
    await api.POST("/projects/{projectId}/schematics/{id}/unlink", {
      params: params(scope),
      body: { version, positionId },
    }),
  );
}

export function planHistoryQuery(scope: PlanScope, before: number | undefined) {
  return queryOptions({
    queryKey: [...planKey(scope), "history", scope.planId, before],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET("/projects/{projectId}/schematics/{id}/history", {
          params: { ...params(scope), query: before ? { before } : {} },
          signal,
        }),
      ),
    gcTime: 0,
  });
}
