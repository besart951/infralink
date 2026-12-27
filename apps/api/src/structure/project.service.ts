import type { ProjectStatus, Result } from "@infralink/domain";
import { canManageProjects, activeProjectAccess, err, ok } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantResult, inTenantTransaction } from "../db/tenant-transactions.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { Actor } from "./actor.ts";
import { CabinetRepository } from "./cabinet.repository.ts";
import { ProjectRepository } from "./project.repository.ts";
import type { ProjectRow, ProjectValues } from "./project.repository.ts";
import type { StructureError } from "./structure.service.ts";

export type ProjectView = ProjectRow & { readonly cabinetIds: ReadonlyArray<string> };

const FORBIDDEN = { code: "FORBIDDEN" } as const;
const NOT_FOUND = { code: "NOT_FOUND" } as const;

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/**
 * Projekte mit Zeitraum, Phase und Schaltschränken (FA-301, FA-302, FA-304). Bauherr verwaltet; Planer,
 * Unternehmer und Lesezugriff sehen die Projekte, denen sie zugewiesen sind (FA-104).
 */
@Injectable()
export class ProjectService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly projects: ProjectRepository,
    private readonly cabinets: CabinetRepository,
  ) {}

  private transaction<T>(context: TenantContext, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return inTenantTransaction(this.database.db, context.tenantId, work);
  }

  /** Schreibende Arbeit: ein Fehlerresultat rollt alles zurück, auch Audit und Outbox. */
  private write<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, StructureError>>,
  ): Promise<Result<T, StructureError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  private async visible(tx: TenantTx, context: TenantContext, row: ProjectRow): Promise<boolean> {
    return (
      canManageProjects(context.member) ||
      (await this.projects.idsOfMember(tx, context.userId)).includes(row.id)
    );
  }

  async list(context: TenantContext): Promise<ReadonlyArray<ProjectView>> {
    return this.transaction(context, async (tx) => {
      const rows = await this.projects.list(tx);
      const own = canManageProjects(context.member)
        ? undefined
        : await this.projects.assignmentsOfMember(tx, context.userId);
      const visible = own === undefined ? rows : rows.filter((row) => own.has(row.id));
      const cabinets = await this.projects.cabinetIdsByProject(tx);
      return visible.map((row) => ({
        ...row,
        cabinetIds: cabinets.get(row.id) ?? [],
        costing:
          context.member.companyType === "owner"
            ? "offers"
            : activeProjectAccess(row.status, own?.get(row.id))
              ? "firm"
              : null,
      }));
    });
  }

  async get(context: TenantContext, id: string): Promise<Result<ProjectView, StructureError>> {
    return this.write(context, async (tx) => {
      const row = await this.projects.find(tx, id);
      if (row === undefined || !(await this.visible(tx, context, row))) {
        return err(NOT_FOUND);
      }
      return ok({ ...row, cabinetIds: await this.projects.cabinetIds(tx, row.id) });
    });
  }

  async create(
    context: TenantContext,
    values: ProjectValues,
  ): Promise<Result<ProjectView, StructureError>> {
    if (!canManageProjects(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const created = await this.projects.create(tx, actorOf(context), values);
      return created.ok ? ok({ ...created.value, cabinetIds: [] }) : err(created.error);
    });
  }

  async update(
    context: TenantContext,
    id: string,
    version: number,
    values: Partial<ProjectValues> & { readonly status?: ProjectStatus },
  ): Promise<Result<ProjectView, StructureError>> {
    if (!canManageProjects(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const before = await this.projects.find(tx, id);
      if (before === undefined) {
        return err(NOT_FOUND);
      }
      // Wiedereröffnen prüft der Trigger: ein Schaltschrank darf nicht in zwei offenen Projekten liegen (FA-304).
      const updated = await this.projects.update(tx, actorOf(context), before, version, values);
      if (!updated.ok) {
        return err(updated.error);
      }
      return ok({ ...updated.value, cabinetIds: await this.projects.cabinetIds(tx, id) });
    });
  }

  /** Schaltschrank zuweisen; liegt er in einem anderen offenen Projekt, nennt der Fehler dieses (FA-304). */
  async addCabinet(
    context: TenantContext,
    projectId: string,
    cabinetId: string,
  ): Promise<Result<undefined, StructureError>> {
    if (!canManageProjects(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const project = await this.projects.find(tx, projectId);
      if (
        project === undefined ||
        (await this.cabinets.find(tx, cabinetId, context.tenantId)) === undefined
      ) {
        return err(NOT_FOUND);
      }
      if (project.status === "closed") {
        return err({ code: "PROJECT_CLOSED" });
      }
      const added = await this.projects.addCabinet(tx, actorOf(context), project, cabinetId);
      return added.ok ? added : err(added.error);
    });
  }

  async removeCabinet(
    context: TenantContext,
    projectId: string,
    cabinetId: string,
  ): Promise<Result<undefined, StructureError>> {
    if (!canManageProjects(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const project = await this.projects.find(tx, projectId);
      if (project === undefined) {
        return err(NOT_FOUND);
      }
      if (project.status === "closed") {
        return err({ code: "PROJECT_CLOSED" });
      }
      const removed = await this.projects.removeCabinet(tx, actorOf(context), project, cabinetId);
      return removed ? ok(undefined) : err(NOT_FOUND);
    });
  }
}
