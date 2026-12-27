import { and, eq } from "drizzle-orm";
import { projectRole } from "@infralink/domain";
import { companies, projectMembers, tenantMembers } from "./schema/index.ts";
import type { TenantTx } from "./database.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
/** Mandant, Firma und Projektzugriff in der Fachtransaktion nochmals prüfen. */
export async function projectIdentity(
  tx: TenantTx,
  ctx: TenantContext,
  projectId: string | null,
  write: boolean,
) {
  const { tenantId, userId, member } = ctx;
  const query = tx
    .select({ name: companies.name, by: tenantMembers.displayName })
    .from(tenantMembers)
    .innerJoin(
      companies,
      and(
        eq(companies.id, tenantMembers.companyId),
        eq(companies.tenantId, tenantMembers.tenantId),
      ),
    )
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, userId),
        eq(tenantMembers.companyId, member.companyId),
        eq(companies.type, member.companyType),
        eq(tenantMembers.isAdmin, member.isAdmin),
      ),
    );
  const [identity] = await (write ? query.for("share") : query);
  if (!identity) {
    return null;
  }

  if (member.companyType === "owner") {
    return { ...identity, role: projectRole(member, undefined) };
  }
  if (!projectId) {
    return null;
  }
  const access = tx
    .select({ access: projectMembers.access })
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.tenantId, tenantId),
        eq(projectMembers.userId, userId),
        eq(projectMembers.projectId, projectId),
      ),
    );
  const [assignment] = await (write ? access.for("share") : access);
  return { ...identity, role: projectRole(member, assignment?.access) };
}
