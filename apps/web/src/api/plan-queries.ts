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

export type PlanList = paths[typeof plans]["get"]["responses"][200]["content"]["application/json"];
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

const activate = "/projects/{projectId}/schematics/{id}/activate";
export type Activation =
  paths[typeof activate]["post"]["requestBody"]["content"]["application/json"];
export async function activatePlan(scope: PlanScope, body: Activation) {
  return unwrap(await api.POST(activate, { params: params(scope), body }));
}
const resolve = "/projects/{projectId}/schematics/{id}/resolve";
export async function resolveCase(
  scope: PlanScope,
  body: paths[typeof resolve]["post"]["requestBody"]["content"]["application/json"],
) {
  return unwrap(await api.POST(resolve, { params: params(scope), body }));
}
export type SeriesInput = {
  number: string;
  title: string;
  trade: string;
  index: string;
  parent?: { id: string; version: number };
};
export async function uploadPlan(
  { tenantId, projectId }: ProjectScope,
  file: File,
  drawing: Schematic,
  revision: SeriesInput,
) {
  const form = new FormData();
  form.set("file", file);
  form.set("revision", JSON.stringify(revision));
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

export function portfolioQuery(scope: ProjectScope, offset: number, issues: boolean) {
  return queryOptions({
    queryKey: [...planKey(scope), "devices", "overview", offset, issues],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET("/projects/{projectId}/schematics/overview", {
          params: {
            path: { projectId: scope.projectId },
            header: tenantHeader(scope.tenantId),
            query: { offset, issues },
          },
          signal,
        }),
      ),
  });
}
export type PlanSite =
  paths["/field-devices/{deviceId}/schematics"]["get"]["responses"][200]["content"]["application/json"][number];
export function deviceSitesQuery(tenantId: string, deviceId: string) {
  return queryOptions({
    queryKey: [...structureKey(tenantId), "schematics", "devices", "locations", deviceId],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET("/field-devices/{deviceId}/schematics", {
          params: { path: { deviceId }, header: tenantHeader(tenantId) },
          signal,
        }),
      ),
  });
}
