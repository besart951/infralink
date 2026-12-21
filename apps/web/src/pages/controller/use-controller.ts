import { controllerGaDevice } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { buildingGroupsQuery, cabinetQuery, cabinetsQuery } from "../../api/structure-queries.ts";

/** FA-209. Der ganze GA-Code identifiziert das Blatt, auch bei einem Direkteinstieg. */
export function resolveSheet<
  C extends { letter: string; mstpDevices: ReadonlyArray<{ gaDevice: string }> },
>(
  controllers: ReadonlyArray<C>,
  gaDevice: string,
): { controller: C; mstp: C["mstpDevices"][number] | undefined } | undefined {
  const controller = controllers.find((row) => row.letter === gaDevice.charAt(0));
  if (!controller) {
    return undefined;
  }
  const mstp = controller.mstpDevices.find((device) => device.gaDevice === gaDevice);
  if (!mstp && gaDevice !== controllerGaDevice(controller.letter)) {
    return undefined;
  }
  return { controller, mstp };
}

/**
 * Löst den lesbaren Pfad der URL (Gruppe «228», Schrank «1111 00», Controller «BAA») in IDs auf. Die Abfragen
 * teilt die Ansicht mit dem Explorer, sie kommen meist schon aus dem Cache.
 */
export function useController(tenantId: string, group: string, cabinet: string, gaDevice: string) {
  const groups = useQuery(buildingGroupsQuery(tenantId));
  const groupId = groups.data?.find((entry) => entry.number === Number(group))?.id;
  const cabinets = useQuery({
    ...cabinetsQuery(tenantId, groupId ?? ""),
    enabled: groupId !== undefined,
  });
  const cabinetId = cabinets.data?.find((entry) => entry.number.slice(4) === cabinet)?.id;
  const detail = useQuery({
    ...cabinetQuery(tenantId, cabinetId ?? ""),
    enabled: cabinetId !== undefined,
  });
  const sheet = resolveSheet(detail.data?.controllers ?? [], gaDevice);
  const restricted = detail.data?.canOpenObjectLists === false;
  const controller = restricted ? undefined : sheet?.controller;
  const failed = groups.isError || cabinets.isError || detail.isError;
  const missing =
    (groups.data !== undefined && groupId === undefined) ||
    (cabinets.data !== undefined && cabinetId === undefined) ||
    (detail.data !== undefined && !sheet);
  return {
    controller,
    mstp: restricted ? undefined : sheet?.mstp,
    cabinet: detail.data,
    state: failed
      ? ("error" as const)
      : missing
        ? ("missing" as const)
        : restricted
          ? ("restricted" as const)
          : controller === undefined
            ? ("loading" as const)
            : ("ready" as const),
    retry: () => {
      void groups.refetch();
      void cabinets.refetch();
      void detail.refetch();
    },
  };
}
