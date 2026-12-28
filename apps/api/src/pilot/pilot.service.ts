import {
  canManageProjects,
  err,
  ok,
  pilotProblem,
  pilotState,
  samePilotTarget,
} from "@infralink/domain";
import type { PilotProblem } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { PilotRepository } from "./pilot.repository.ts";
import type { PilotEntry } from "./pilot.repository.ts";
import type { PilotRequest } from "./pilot.schemas.ts";

export type PilotError =
  | PilotProblem
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "PROJECT_CLOSED"
  | "TARGET_CHANGED";

@Injectable()
export class PilotService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly data: PilotRepository,
  ) {}
  async read(ctx: TenantContext, projectId: string) {
    if (!canManageProjects(ctx.member)) {
      return err("FORBIDDEN" as const);
    }
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const project = await this.data.access(tx, ctx, projectId);
      if (!project) {
        return err("NOT_FOUND" as const);
      }
      if (!canManageProjects(project)) {
        return err("FORBIDDEN" as const);
      }
      const editable = project.status === "open";
      return ok({
        project: project.name,
        editable,
        targets: await this.data.targets(tx, ctx.tenantId, projectId),
        comparisons: await this.data.comparisons(tx, ctx.tenantId, projectId),
        entries: await this.data.entries(tx, ctx.tenantId, projectId),
      });
    });
  }

  async append(ctx: TenantContext, projectId: string, { code, version, action }: PilotRequest) {
    if (!canManageProjects(ctx.member)) {
      return err("FORBIDDEN" as const);
    }
    return inTenantResult<PilotEntry, PilotError>(this.db.db, ctx.tenantId, async (tx) => {
      const project = await this.data.access(tx, ctx, projectId, true);
      if (!project) {
        return err("NOT_FOUND");
      }
      if (!canManageProjects(project)) {
        return err("FORBIDDEN");
      }
      if (project.status !== "open") {
        return err("PROJECT_CLOSED");
      }
      const entries = await this.data.entries(tx, ctx.tenantId, projectId, code);
      if ((entries.at(-1)?.version ?? 0) !== version) {
        return err("VERSION_CONFLICT");
      }
      const context =
        action.kind === "evidence" || action.kind === "assessment"
          ? {
              targets: await this.data.targets(tx, ctx.tenantId, projectId, true),
              comparisons: await this.data.comparisons(tx, ctx.tenantId, projectId),
            }
          : undefined;
      const problem = pilotProblem(entries, action, context);

      if (problem) {
        return err(problem);
      }
      if (action.kind === "start" || action.kind === "resume") {
        const expected =
          action.kind === "start" ? action.target : pilotState(entries).start?.target;
        const targets = await this.data.targets(tx, ctx.tenantId, projectId, true);
        if (!expected || !targets.some((item) => samePilotTarget(item, expected))) {
          return err("TARGET_CHANGED");
        }
      }
      const saved = await this.data.append(tx, ctx, {
        projectId,
        code,
        version: version + 1,
        action,
        author: project.author,
      });
      return saved ? ok(saved) : err("VERSION_CONFLICT");
    });
  }
}
