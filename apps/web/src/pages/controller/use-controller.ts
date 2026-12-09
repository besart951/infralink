import { useQuery } from "@tanstack/react-query";
import { buildingGroupsQuery, cabinetQuery, cabinetsQuery } from "../../api/structure-queries.ts";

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
  const controller = detail.data?.controllers.find((entry) => entry.letter === gaDevice.charAt(0));
  const failed = groups.isError || cabinets.isError || detail.isError;
  const missing =
    (groups.data !== undefined && groupId === undefined) ||
    (cabinets.data !== undefined && cabinetId === undefined) ||
    (detail.data !== undefined && controller === undefined);
  return {
    controller,
    cabinet: detail.data,
    state: failed
      ? ("error" as const)
      : missing
        ? ("missing" as const)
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
