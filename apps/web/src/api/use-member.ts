import type { Member } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { sessionQuery, tenantsQuery } from "./queries.ts";

/**
 * Das angemeldete Konto im Mandanten für Rechteprüfungen in der Oberfläche. Nur Anzeige: der Server prüft jede
 * Anfrage selbst (AGENTS.md).
 */
export function useMember(tenantId: string): Member | undefined {
  const session = useQuery(sessionQuery);
  const tenants = useQuery(tenantsQuery);
  const membership = tenants.data?.find((tenant) => tenant.tenantId === tenantId);
  const user = session.data?.user;
  return membership === undefined || user === undefined
    ? undefined
    : {
        userId: user.id,
        companyId: membership.companyId,
        companyType: membership.companyType,
        isAdmin: membership.isAdmin,
      };
}
