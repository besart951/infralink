import type { Member } from "@infralink/domain";
import { COMPANY_TYPES, isOneOf } from "@infralink/domain";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { createParamDecorator, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { DatabaseClient } from "../db/database.client.ts";
import { apiError } from "../http/api-error.ts";
import { AccountRepository } from "./account.repository.ts";

export const TENANT_HEADER = "x-tenant-id";

/** Angemeldetes Konto im gewählten Mandanten, geprüft bei jeder Anfrage (ADR 0003). */
export type TenantContext = {
  readonly tenantId: string;
  readonly userId: string;
  readonly member: Member;
};

type ContextRequest = Request & {
  user?: { readonly id: string };
  tenantContext?: TenantContext;
};

const tenantIdSchema = z.uuid();

/**
 * Prüft nach der Anmeldung (globaler AuthGuard von Better Auth), dass das Konto Mitglied des Mandanten aus dem
 * Header `X-Tenant-Id` ist. Erst danach setzen Services die Mandanten-ID für RLS.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly database: DatabaseClient,
    private readonly accounts: AccountRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ContextRequest>();
    const userId = request.user?.id;
    if (userId === undefined) {
      throw apiError(401, "UNAUTHENTICATED", "Bitte melden Sie sich an.");
    }
    const parsed = tenantIdSchema.safeParse(request.header(TENANT_HEADER));
    if (!parsed.success) {
      throw apiError(400, "TENANT_REQUIRED", "Der Mandant fehlt (Header X-Tenant-Id).");
    }
    const memberships = await this.accounts.tenantsOf(this.database.db, userId);
    const membership = memberships.find((entry) => entry.tenantId === parsed.data);
    if (membership === undefined || !isOneOf(COMPANY_TYPES, membership.companyType)) {
      throw apiError(403, "NOT_A_MEMBER", "Sie sind bei diesem Mandanten nicht freigeschaltet.");
    }
    request.tenantContext = {
      tenantId: membership.tenantId,
      userId,
      member: {
        userId,
        companyId: membership.companyId,
        companyType: membership.companyType,
        isAdmin: membership.isAdmin,
      },
    };
    return true;
  }
}

/** Mandantenkontext im Handler; nur hinter `TenantGuard` verwenden. */
export const CurrentTenant = createParamDecorator(
  (_data: unknown, context: ExecutionContext): TenantContext => {
    const request = context.switchToHttp().getRequest<ContextRequest>();
    if (request.tenantContext === undefined) {
      throw new Error("TenantGuard fehlt vor @CurrentTenant()");
    }
    return request.tenantContext;
  },
);
