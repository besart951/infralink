import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, tenantHeader, unwrap } from "./client.ts";
import { structureKey } from "./structure-queries.ts";

/**
 * Feldgeräte und BACnet-Objekte eines Controllers (Pflichtenheft 4.5, 4.6). Sie hängen unter den Strukturdaten,
 * damit Zähler im Explorer und in der Controller-Ansicht gemeinsam ungültig werden.
 */
export function devicesKey(tenantId: string, controllerId: string) {
  return [...structureKey(tenantId), "controller", controllerId, "devices"] as const;
}

async function fetchList(tenantId: string, controllerId: string, mstpDeviceId?: string) {
  return unwrap(
    await api.GET("/controllers/{id}/field-devices", {
      params: {
        path: { id: controllerId },
        header: tenantHeader(tenantId),
        query: { mstpDeviceId },
      },
    }),
  );
}

type DeviceListDto = Awaited<ReturnType<typeof fetchList>>;
export type DeviceSummaryDto = DeviceListDto["devices"][number];

/** FA-706: Nach Ablauf vom Server prüfen lassen, ob ein Heartbeat verlängert hat.
 * Die Bereinigung im Hintergrund läuft nur alle 15 Sekunden. */
export function lockRefreshDelay(
  devices: ReadonlyArray<Pick<DeviceSummaryDto, "lockedBy">>,
  now: number,
) {
  let next = Infinity;
  for (const { lockedBy } of devices) {
    if (lockedBy) {
      const expiry = Date.parse(lockedBy.expiresAt);
      if (Number.isFinite(expiry)) {
        next = Math.min(next, expiry);
      }
    }
  }
  // Bei abweichender Uhr kein enges Polling.
  return next === Infinity ? false : next < now - 1000 ? 15_000 : Math.max(100, next - now + 50);
}

export const deviceListQuery = (tenantId: string, controllerId: string, mstpDeviceId?: string) =>
  queryOptions({
    queryKey: [...devicesKey(tenantId, controllerId), "list", mstpDeviceId],
    queryFn: async () => fetchList(tenantId, controllerId, mstpDeviceId),
    refetchInterval: (query) => lockRefreshDelay(query.state.data?.devices ?? [], Date.now()),
  });

async function fetchDetail(tenantId: string, id: string) {
  return unwrap(
    await api.GET("/field-devices/{id}", {
      params: { path: { id }, header: tenantHeader(tenantId) },
    }),
  );
}

export type DeviceDetailDto = Awaited<ReturnType<typeof fetchDetail>>;
export type ObjectRowDto = DeviceDetailDto["objects"][number];

export const deviceDetailQuery = (tenantId: string, controllerId: string, id: string) =>
  queryOptions({
    queryKey: [...devicesKey(tenantId, controllerId), "detail", id],
    queryFn: async () => fetchDetail(tenantId, id),
  });

export type OptionSelection = {
  readonly mstpDeviceId?: string;
  readonly plantId?: string;
  readonly systemPart?: string;
  readonly apparatus?: string;
};

async function fetchOptions(tenantId: string, controllerId: string, selection: OptionSelection) {
  return unwrap(
    await api.GET("/controllers/{id}/field-device-options", {
      params: {
        path: { id: controllerId },
        header: tenantHeader(tenantId),
        query: selection,
      },
    }),
  );
}

/** Stufenweise Auswahl beim Anlegen (FA-501); die vorige Stufe bleibt sichtbar, bis die nächste da ist. */
export const deviceOptionsQuery = (
  tenantId: string,
  controllerId: string,
  selection: OptionSelection,
) =>
  queryOptions({
    queryKey: [...devicesKey(tenantId, controllerId), "options", selection],
    queryFn: async () => fetchOptions(tenantId, controllerId, selection),
    placeholderData: keepPreviousData,
  });

export type ObjectQuery = {
  readonly mstpDeviceId?: string;
  readonly plantId?: string;
  readonly errors?: boolean;
  readonly type?: string;
  readonly q?: string;
  readonly deviation?: boolean;
  readonly responsibility?: "P" | "U";
  readonly offset: number;
  readonly limit: number;
};

async function fetchObjects(tenantId: string, controllerId: string, query: ObjectQuery) {
  return unwrap(
    await api.GET("/controllers/{id}/objects", {
      params: { path: { id: controllerId }, header: tenantHeader(tenantId), query },
    }),
  );
}

/** Eine Seite der flachen Objektliste mit Filtern (FA-552, FA-553, NFA-102). */
export const objectPageQuery = (tenantId: string, controllerId: string, query: ObjectQuery) =>
  queryOptions({
    queryKey: [...devicesKey(tenantId, controllerId), "objects", query],
    queryFn: async () => fetchObjects(tenantId, controllerId, query),
    placeholderData: keepPreviousData,
  });
