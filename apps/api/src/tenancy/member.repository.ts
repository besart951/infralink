import type { CompanyType, Member, ProjectAccess, Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { uniqueConstraint } from "../db/postgres-errors.ts";
import {
  authUsers,
  companies,
  projectMembers,
  projects,
  tenantMembers,
} from "../db/schema/index.ts";

export type MemberView = Member & {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly version: number;
};

export type MemberError =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE" };

type Actor = { readonly tenantId: string; readonly actorId: string };

const memberColumns = {
  id: tenantMembers.id,
  userId: tenantMembers.userId,
  companyId: tenantMembers.companyId,
  companyType: sql<CompanyType>`${companies.type}`,
  isAdmin: tenantMembers.isAdmin,
  version: tenantMembers.version,
  name: tenantMembers.displayName,
  email: authUsers.email,
};

/** Mitgliedschaften und Projektzuweisungen eines Mandanten (FA-102, FA-104). */
export class MemberRepository {
  private query(tx: TenantTx) {
    return tx
      .select(memberColumns)
      .from(tenantMembers)
      .innerJoin(companies, eq(companies.id, tenantMembers.companyId))
      .innerJoin(authUsers, eq(authUsers.id, tenantMembers.userId));
  }

  async list(tx: TenantTx, companyId: string | undefined): Promise<ReadonlyArray<MemberView>> {
    const base = this.query(tx);
    const filtered =
      companyId === undefined ? base : base.where(eq(tenantMembers.companyId, companyId));
    return filtered.orderBy(asc(tenantMembers.displayName));
  }

  async displayName(tx: TenantTx, member: { readonly tenantId: string; readonly userId: string }) {
    const [row] = await tx
      .select({ name: tenantMembers.displayName })
      .from(tenantMembers)
      .where(
        and(eq(tenantMembers.tenantId, member.tenantId), eq(tenantMembers.userId, member.userId)),
      );
    return row?.name;
  }

  async find(tx: TenantTx, userId: string): Promise<MemberView | undefined> {
    const [row] = await this.query(tx).where(eq(tenantMembers.userId, userId));
    return row;
  }

  async add(
    tx: TenantTx,
    actor: Actor,
    values: {
      readonly userId: string;
      readonly companyId: string;
      readonly displayName: string;
      readonly isAdmin: boolean;
    },
  ): Promise<Result<undefined, MemberError>> {
    try {
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .insert(tenantMembers)
          .values({ tenantId: actor.tenantId, ...values })
          .returning(),
      );
      if (row === undefined) {
        return err({ code: "DUPLICATE" });
      }
      await recordChange(tx, {
        visibility: { kind: "admins" },
        ...actor,
        entity: "tenant_member",
        entityId: row.id,
        operation: "create",
        version: row.version,
        oldValues: undefined,
        newValues: { userId: row.userId, companyId: row.companyId, isAdmin: row.isAdmin },
      });
      return ok(undefined);
    } catch (error: unknown) {
      if (uniqueConstraint(error) !== undefined) {
        return err({ code: "DUPLICATE" });
      }
      throw error;
    }
  }

  async setAdmin(
    tx: TenantTx,
    actor: Actor,
    member: MemberView,
    expectedVersion: number,
    isAdmin: boolean,
  ): Promise<Result<undefined, MemberError>> {
    if (member.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    if (member.isAdmin === isAdmin) {
      return ok(undefined);
    }
    const [row] = await tx
      .update(tenantMembers)
      .set({ isAdmin, version: sql`${tenantMembers.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(tenantMembers.id, member.id), eq(tenantMembers.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: { kind: "admins" },
      ...actor,
      entity: "tenant_member",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { isAdmin: member.isAdmin },
      newValues: { isAdmin: row.isAdmin },
    });
    return ok(undefined);
  }

  async remove(tx: TenantTx, actor: Actor, member: MemberView): Promise<void> {
    await tx.delete(tenantMembers).where(eq(tenantMembers.id, member.id));
    await recordChange(tx, {
      visibility: { kind: "admins" },
      ...actor,
      entity: "tenant_member",
      entityId: member.id,
      operation: "delete",
      version: member.version,
      oldValues: { userId: member.userId, companyId: member.companyId, isAdmin: member.isAdmin },
      newValues: undefined,
    });
  }

  async projectExists(tx: TenantTx, projectId: string): Promise<boolean> {
    const [row] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId));
    return row !== undefined;
  }

  async projectAccess(
    tx: TenantTx,
    projectId: string,
    userId: string,
  ): Promise<ProjectAccess | undefined> {
    const [row] = await tx
      .select({ access: projectMembers.access })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    return row?.access;
  }

  async setProjectAccess(
    tx: TenantTx,
    actor: Actor,
    projectId: string,
    userId: string,
    access: ProjectAccess | undefined,
  ): Promise<void> {
    const before = await this.projectAccess(tx, projectId, userId);
    if (before === access) {
      return;
    }
    if (access === undefined) {
      await tx
        .delete(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    } else {
      await tx
        .insert(projectMembers)
        .values({ tenantId: actor.tenantId, projectId, userId, access })
        .onConflictDoUpdate({
          target: [projectMembers.tenantId, projectMembers.projectId, projectMembers.userId],
          set: { access },
        });
    }
    const operation = before === undefined ? "create" : access === undefined ? "delete" : "update";
    // Eine Zuweisung hat keine eigene ID; das Ereignis trägt das Konto und den Geltungsbereich Projekt.
    await recordChange(tx, {
      visibility: { kind: "admins" },
      ...actor,
      projectId,
      entity: "project_member",
      entityId: userId,
      operation,
      version: 1,
      oldValues: before === undefined ? undefined : { access: before },
      newValues: access === undefined ? undefined : { access },
    });
  }
}
