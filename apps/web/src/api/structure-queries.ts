import { queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";

/** Schlüssel aller Strukturdaten eines Mandanten; nach Änderungen gemeinsam ungültig machen. */
export function structureKey(tenantId: string) {
  return ["tenant", tenantId, "structure"] as const;
}

function projectQuery(projectId: string | undefined) {
  return projectId === undefined ? {} : { projectId };
}

/** Explorer, erste Ebene (FA-551); optional nur die Schaltschränke eines Projekts (FA-302). */
export const buildingGroupsQuery = (tenantId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "groups", projectId ?? "alle"],
    queryFn: async () =>
      unwrap(
        await api.GET("/building-groups", {
          params: { header: tenantHeader(tenantId), query: projectQuery(projectId) },
        }),
      ),
  });

export const explorerSearchQuery = (
  tenantId: string,
  q: string,
  projectId: string | undefined,
  offset: number,
) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "search", projectId ?? "alle", q, offset],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET("/structure/search", {
          params: {
            header: tenantHeader(tenantId),
            query: { q, ...projectQuery(projectId), offset },
          },
          signal,
        }),
      ),
  });

export const cabinetsQuery = (tenantId: string, groupId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "cabinets", groupId, projectId ?? "alle"],
    queryFn: async () =>
      unwrap(
        await api.GET("/building-groups/{id}/cabinets", {
          params: {
            path: { id: groupId },
            header: tenantHeader(tenantId),
            query: projectQuery(projectId),
          },
        }),
      ),
  });

export const cabinetQuery = (tenantId: string, cabinetId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "cabinet", cabinetId],
    queryFn: async () =>
      unwrap(
        await api.GET("/cabinets/{id}", {
          params: { path: { id: cabinetId }, header: tenantHeader(tenantId) },
        }),
      ),
  });

export const iwsCodesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "iws"],
    queryFn: async () =>
      unwrap(await api.GET("/iws-codes", { params: { header: tenantHeader(tenantId) } })),
  });

export const projectsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "projects"],
    queryFn: async () =>
      unwrap(await api.GET("/projects", { params: { header: tenantHeader(tenantId) } })),
  });

/** Zähler für den Baum, z. B. «12 FG · 87 Obj» (FA-551). */
export function countLabel(counts: {
  readonly fieldDevices: number;
  readonly objects: number;
}): string {
  return `${counts.fieldDevices} FG · ${counts.objects} Obj`;
}

export const plantRoomsQuery = (tenantId: string, plantId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "rooms", plantId],
    queryFn: async () =>
      unwrap(
        await api.GET("/plants/{id}/rooms", {
          params: { path: { id: plantId }, header: tenantHeader(tenantId) },
        }),
      ),
  });

export const roomDevicesQuery = (tenantId: string, roomId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "room", roomId, "devices"],
    enabled: roomId !== "",
    queryFn: async () =>
      unwrap(
        await api.GET("/rooms/{id}/devices", {
          params: { path: { id: roomId }, header: tenantHeader(tenantId) },
        }),
      ),
  });
