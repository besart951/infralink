import type { AccountProfile } from "./account.repository.ts";
import type { CompanyType, ProjectAccess, Result } from "@infralink/domain";
import {
  canAssignToProject,
  canGrantAdmin,
  canManageCompanies,
  canManageMember,
  canManageTenant,
  err,
  ok,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantResult, inTenantTransaction } from "../db/tenant-transactions.ts";
import { AccountRepository } from "./account.repository.ts";
import type { TenantMembership } from "./account.repository.ts";
import { CompanyRepository } from "./company.repository.ts";
import type { CompanyRow } from "./company.repository.ts";
import { MemberRepository } from "./member.repository.ts";
import type { MemberView } from "./member.repository.ts";
import { SignInLinks } from "./sign-in-links.ts";
import { TenantRepository } from "./tenant.repository.ts";
import type { TenantRow } from "./tenant.repository.ts";
import type { TenantContext } from "./tenant-context.ts";

export type TenancyError =
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE" }
  | { readonly code: "NOT_NEEDED" }
  | { readonly code: "SELF" };

const FORBIDDEN = { code: "FORBIDDEN" } as const;
const NOT_FOUND = { code: "NOT_FOUND" } as const;

function actorOf(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/** Firmen, Mitarbeitende und Projektzuweisungen; jede Prüfung über die Rechtefunktionen aus packages/domain. */
@Injectable()
export class TenancyService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly accounts: AccountRepository,
    private readonly companies: CompanyRepository,
    private readonly members: MemberRepository,
    private readonly signInLinks: SignInLinks,
    private readonly tenants: TenantRepository,
  ) {}

  async tenant(context: TenantContext): Promise<Result<TenantRow, TenancyError>> {
    const row = await inTenantTransaction(this.database.db, context.tenantId, (tx) =>
      this.tenants.current(tx, context.tenantId),
    );
    return row === undefined ? err(NOT_FOUND) : ok(row);
  }

  /** Mandanteneinstellungen ändern, nur Mandanten-Admin (Pflichtenheft 2.3). */
  async renameTenant(
    context: TenantContext,
    version: number,
    name: string,
  ): Promise<Result<TenantRow, TenancyError>> {
    if (!canManageTenant(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const tenant = await this.tenants.current(tx, context.tenantId);
      if (tenant === undefined) {
        return err(NOT_FOUND);
      }
      return this.tenants.rename(tx, context.userId, tenant, version, name);
    });
  }

  /** Schreibende Arbeit: ein Fehlerresultat rollt alles zurück, auch Audit und Outbox. */
  private write<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, TenancyError>>,
  ): Promise<Result<T, TenancyError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  account(userId: string): Promise<AccountProfile | undefined> {
    return this.accounts.profile(this.database.db, userId);
  }

  async setAccountCode(userId: string, code: string | null): Promise<AccountProfile | undefined> {
    await this.accounts.setCode(this.database.db, userId, code);
    return this.accounts.profile(this.database.db, userId);
  }

  tenantsOf(userId: string): Promise<ReadonlyArray<TenantMembership>> {
    return this.accounts.tenantsOf(this.database.db, userId);
  }

  listCompanies(context: TenantContext): Promise<ReadonlyArray<CompanyRow>> {
    return inTenantTransaction(this.database.db, context.tenantId, (tx) => this.companies.list(tx));
  }

  async createCompany(
    context: TenantContext,
    values: { readonly name: string; readonly type: CompanyType },
  ): Promise<Result<CompanyRow, TenancyError>> {
    if (!canManageCompanies(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, (tx) => this.companies.create(tx, actorOf(context), values));
  }

  async renameCompany(
    context: TenantContext,
    id: string,
    version: number,
    name: string,
  ): Promise<Result<CompanyRow, TenancyError>> {
    if (!canManageCompanies(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, (tx) =>
      this.companies.rename(tx, actorOf(context), id, version, name),
    );
  }

  /** Mandanten-Admin sieht alle, Firmen-Admins und Mitarbeitende nur die eigene Firma (FA-102). */
  listMembers(context: TenantContext): Promise<ReadonlyArray<MemberView>> {
    const companyId = canManageCompanies(context.member) ? undefined : context.member.companyId;
    return inTenantTransaction(this.database.db, context.tenantId, (tx) =>
      this.members.list(tx, companyId),
    );
  }

  /** Einladen: Konto anlegen oder wiederverwenden, Mitgliedschaft anlegen, danach Magic Link senden. */
  async invite(
    context: TenantContext,
    values: {
      readonly email: string;
      readonly name: string;
      readonly companyId: string;
      readonly isAdmin: boolean;
    },
  ): Promise<Result<MemberView, TenancyError>> {
    if (
      !canManageMember(context.member, { companyId: values.companyId, isAdmin: values.isAdmin })
    ) {
      return err(FORBIDDEN);
    }
    const result = await inTenantTransaction(
      this.database.db,
      context.tenantId,
      async (tx): Promise<Result<MemberView, TenancyError>> => {
        const company = await this.companies.find(tx, values.companyId);
        if (company === undefined) {
          return err(NOT_FOUND);
        }
        const account = await this.accounts.findOrCreate(tx, values.email, values.name);
        const added = await this.members.add(tx, actorOf(context), {
          userId: account.id,
          companyId: company.id,
          displayName: values.name,
          isAdmin: values.isAdmin,
        });
        if (!added.ok) {
          return added;
        }
        const member = await this.members.find(tx, account.id);
        return member === undefined ? err(NOT_FOUND) : ok(member);
      },
    );
    if (result.ok) {
      await this.signInLinks.send(result.value.email);
    }
    return result;
  }

  async setAdmin(
    context: TenantContext,
    userId: string,
    version: number,
    isAdmin: boolean,
  ): Promise<Result<undefined, TenancyError>> {
    if (userId === context.userId) {
      return err({ code: "SELF" });
    }
    if (!canGrantAdmin(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const member = await this.members.find(tx, userId);
      if (member === undefined) {
        return err(NOT_FOUND);
      }
      return this.members.setAdmin(tx, actorOf(context), member, version, isAdmin);
    });
  }

  async removeMember(
    context: TenantContext,
    userId: string,
  ): Promise<Result<undefined, TenancyError>> {
    if (userId === context.userId) {
      return err({ code: "SELF" });
    }
    return this.write(context, async (tx) => {
      const member = await this.members.find(tx, userId);
      if (member === undefined) {
        return err(NOT_FOUND);
      }
      if (!canManageMember(context.member, member)) {
        return err(FORBIDDEN);
      }
      await this.members.remove(tx, actorOf(context), member);
      return ok(undefined);
    });
  }

  /** Anmeldelink erneut senden, z. B. wenn die erste Mail nicht ankam. */
  async resendSignInLink(
    context: TenantContext,
    userId: string,
  ): Promise<Result<undefined, TenancyError>> {
    const member = await inTenantTransaction(this.database.db, context.tenantId, (tx) =>
      this.members.find(tx, userId),
    );
    if (member === undefined) {
      return err(NOT_FOUND);
    }
    if (!canManageMember(context.member, member)) {
      return err(FORBIDDEN);
    }
    await this.signInLinks.send(member.email);
    return ok(undefined);
  }

  /** Zuweisen (`edit`, `read-only`) oder entfernen (`undefined`) nach Pflichtenheft 2.3. */
  async assignToProject(
    context: TenantContext,
    projectId: string,
    userId: string,
    access: ProjectAccess | undefined,
  ): Promise<Result<undefined, TenancyError>> {
    return this.write(context, async (tx) => {
      if (!(await this.members.projectExists(tx, projectId))) {
        return err(NOT_FOUND);
      }
      const target = await this.members.find(tx, userId);
      if (target === undefined) {
        return err(NOT_FOUND);
      }
      const actorAccess = await this.members.projectAccess(tx, projectId, context.userId);
      const allowed = canAssignToProject(context.member, actorAccess, target);
      if (!allowed.ok) {
        return allowed;
      }
      await this.members.setProjectAccess(tx, actorOf(context), projectId, userId, access);
      return ok(undefined);
    });
  }
}
