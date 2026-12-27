import { queryOptions } from "@tanstack/react-query";
import type { paths } from "@infralink/api-client";
import { api, tenantHeader, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";
import type { ProjectScope } from "./plan-queries.ts";
const path = "/projects/{projectId}/materials";
const article = "/projects/{projectId}/materials/articles";
const preview = "/projects/{projectId}/materials/preview";
export type Materials = paths[typeof path]["get"]["responses"][200]["content"]["application/json"];
export type MaterialReport = NonNullable<Materials["report"]>;
type Save = paths[typeof path]["put"]["requestBody"]["content"]["application/json"];
type Publish = paths[typeof article]["post"]["requestBody"]["content"]["application/json"];
export const materialKey = (tenantId: string) => [...structureKey(tenantId), "materials"] as const;
export const projectParams = (s: ProjectScope) => ({
  path: { projectId: s.projectId },
  header: tenantHeader(s.tenantId),
});
async function loadMaterials(
  s: ProjectScope,
  brief: boolean,
  signal: AbortSignal,
): Promise<Materials> {
  const read = async (offset: number) =>
    unwrap(
      await api.GET(path, { params: { ...projectParams(s), query: { brief, offset } }, signal }),
    );
  const data = await read(0);
  let offset = data.next;
  while (offset !== null) {
    const page = await read(offset);
    if (
      page.snapshot !== data.snapshot ||
      page.report?.id !== data.report?.id ||
      (page.next !== null && page.next <= offset)
    ) {
      throw Error("Materialstand während des Ladens geändert. Bitte erneut laden.");
    }
    data.sources.push(...page.sources);
    data.articles.push(...page.articles);
    data.history.push(...page.history);
    if (data.report && page.report) {
      data.report.lines.push(...page.report.lines);
      data.report.totals.push(...page.report.totals);
    }
    offset = page.next;
  }
  return { ...data, next: null };
}
const viewKey = (s: ProjectScope) => [...materialKey(s.tenantId), s.projectId, "devices"] as const;
export const materialsQuery = (s: ProjectScope, brief = false) =>
  queryOptions({
    queryKey: [...viewKey(s), brief],
    gcTime: 0,
    queryFn: ({ signal }) => loadMaterials(s, brief, signal),
  });
type Preview = NonNullable<paths[typeof preview]["get"]["parameters"]["query"]>;
export const materialPreview = (s: ProjectScope, query: Preview) =>
  queryOptions({
    queryKey: [...viewKey(s), "preview", query],
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      unwrap(await api.GET(preview, { params: { ...projectParams(s), query }, signal })),
  });
export const saveMaterials = async (s: ProjectScope, body: Save) =>
  unwrap(await api.PUT(path, { params: projectParams(s), body }));
export const publishArticle = async (s: ProjectScope, body: Publish) =>
  unwrap(await api.POST(article, { params: projectParams(s), body }));
