import { cabinetRole, mayReadHistory, mayEditProjectTemplates } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { ProjectRepository } from "./project.repository.ts";

/** Gemeinsamer Projektzugriff für Pläne und daraus abgeleitete Listen. */
export async function projectAccess(
  projects: ProjectRepository,
  tx: TenantTx,
  ctx: TenantContext,
  projectId: string,
  write = false,
) {
  const project = await projects.find(tx, projectId, write);
  if (!project) {
    return null;
  }
  const role = cabinetRole(
    ctx.member,
    await projects.assignmentsForProject(tx, ctx.userId, projectId),
  );
  if (!role) {
    return null;
  }
  return {
    project,
    role,
    canEdit: mayEditProjectTemplates(role, project.phase, project.status),
    canReadHistory: mayReadHistory(role),
  };
}
