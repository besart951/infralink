import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { Session } from "@thallesp/nestjs-better-auth";
import type { UserSession } from "@thallesp/nestjs-better-auth";
import { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { AccountProfile } from "./account.repository.ts";
import type { CompanyRow } from "./company.repository.ts";
import type { MemberView } from "./member.repository.ts";
import type { TenantRow } from "./tenant.repository.ts";
import type { TenancyError } from "./tenancy.service.ts";
import { TenancyService } from "./tenancy.service.ts";
import {
  accountSchema,
  companySchema,
  createCompanySchema,
  inviteSchema,
  memberSchema,
  projectAccessSchema,
  renameCompanySchema,
  renameTenantSchema,
  tenantSchema,
  tenantSettingsSchema,
  updateAccountSchema,
  updateMemberSchema,
} from "./tenancy.schemas.ts";
import type {
  UpdateAccount,
  CreateCompany,
  Invite,
  ProjectAccessBody,
  RenameCompany,
  RenameTenant,
  UpdateMember,
} from "./tenancy.schemas.ts";
import type { TenantContext } from "./tenant-context.ts";
import { CurrentTenant, TenantGuard } from "./tenant-context.ts";

type Company = z.infer<typeof companySchema>;
type MemberDto = z.infer<typeof memberSchema>;
type TenantSettings = z.infer<typeof tenantSettingsSchema>;

function toTenant(row: TenantRow): TenantSettings {
  return { id: row.id, name: row.name, version: row.version };
}

function toCompany(row: CompanyRow): Company {
  return { id: row.id, name: row.name, type: row.type, version: row.version };
}

function toMember(row: MemberView): MemberDto {
  return {
    userId: row.userId,
    name: row.name,
    email: row.email,
    companyId: row.companyId,
    companyType: row.companyType,
    isAdmin: row.isAdmin,
    version: row.version,
  };
}

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
function httpError(error: TenancyError): never {
  switch (error.code) {
    case "FORBIDDEN":
      throw apiError(403, "FORBIDDEN", "Dafür fehlen Ihnen die Rechte.");
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "VERSION_CONFLICT":
      throw apiError(409, "VERSION_CONFLICT", "Der Datensatz wurde inzwischen geändert.");
    case "DUPLICATE":
      throw apiError(409, "DUPLICATE", "Diesen Eintrag gibt es bereits.");
    case "NOT_NEEDED":
      throw apiError(409, "NOT_NEEDED", "Bauherr-Mitarbeitende haben Zugriff auf alle Projekte.");
    case "SELF":
      throw apiError(409, "SELF", "Die eigene Mitgliedschaft können Sie nicht ändern.");
    default:
      return error satisfies never;
  }
}

@ApiTags("Konto")
@ApiCookieAuth()
@Controller("me")
export class AccountController {
  constructor(private readonly tenancy: TenancyService) {}

  /** Mandanten des angemeldeten Kontos für die Auswahl nach der Anmeldung (ADR 0003). */
  @Get("tenants")
  @ZodResponse(200, z.array(tenantSchema))
  async tenants(
    @Session() session: UserSession,
  ): Promise<ReadonlyArray<z.infer<typeof tenantSchema>>> {
    const memberships = await this.tenancy.tenantsOf(session.user.id);
    return memberships.map((entry) => tenantSchema.parse(entry));
  }

  /** Eigenes Konto mit Kürzel (FA-106). */
  @Get("account")
  @ZodResponse(200, accountSchema)
  async account(@Session() session: UserSession): Promise<z.infer<typeof accountSchema>> {
    return toAccount(await this.tenancy.account(session.user.id));
  }

  /** Kürzel für Spalte AV setzen; leer = Teil der E-Mail vor dem @ (FA-106). */
  @Patch("account")
  @ZodResponse(200, accountSchema)
  async updateAccount(
    @Session() session: UserSession,
    @Body({ schema: updateAccountSchema }) body: UpdateAccount,
  ): Promise<z.infer<typeof accountSchema>> {
    return toAccount(
      await this.tenancy.setAccountCode(session.user.id, body.code === "" ? null : body.code),
    );
  }
}

function toAccount(profile: AccountProfile | undefined): z.infer<typeof accountSchema> {
  if (profile === undefined) {
    throw apiError(404, "NOT_FOUND", "Konto nicht gefunden.");
  }
  return {
    ...profile,
    effectiveCode: profile.code ?? profile.email.split("@")[0] ?? profile.email,
  };
}

@ApiTags("Firmen und Mitarbeitende")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class TenancyController {
  constructor(private readonly tenancy: TenancyService) {}

  @Get("tenant")
  @ZodResponse(200, tenantSettingsSchema)
  async tenant(@CurrentTenant() context: TenantContext): Promise<TenantSettings> {
    const result = await this.tenancy.tenant(context);
    return result.ok ? toTenant(result.value) : httpError(result.error);
  }

  /** Mandanteneinstellungen, nur Mandanten-Admin (FA-101, Pflichtenheft 2.3). */
  @Patch("tenant")
  @ZodResponse(200, tenantSettingsSchema)
  async renameTenant(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: renameTenantSchema }) body: RenameTenant,
  ): Promise<TenantSettings> {
    const result = await this.tenancy.renameTenant(context, body.version, body.name);
    return result.ok ? toTenant(result.value) : httpError(result.error);
  }

  @Get("companies")
  @ZodResponse(200, z.array(companySchema))
  async companies(@CurrentTenant() context: TenantContext): Promise<ReadonlyArray<Company>> {
    return (await this.tenancy.listCompanies(context)).map(toCompany);
  }

  @Post("companies")
  @ZodResponse(201, companySchema)
  async createCompany(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: createCompanySchema }) body: CreateCompany,
  ): Promise<Company> {
    const result = await this.tenancy.createCompany(context, body);
    return result.ok ? toCompany(result.value) : httpError(result.error);
  }

  @Patch("companies/:id")
  @ZodResponse(200, companySchema)
  async renameCompany(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: renameCompanySchema }) body: RenameCompany,
  ): Promise<Company> {
    const result = await this.tenancy.renameCompany(context, id, body.version, body.name);
    return result.ok ? toCompany(result.value) : httpError(result.error);
  }

  @Get("members")
  @ZodResponse(200, z.array(memberSchema))
  async members(@CurrentTenant() context: TenantContext): Promise<ReadonlyArray<MemberDto>> {
    return (await this.tenancy.listMembers(context)).map(toMember);
  }

  /** Einladen per E-Mail; das Konto erhält einen Magic Link (FA-102, FA-103). */
  @Post("members")
  @ZodResponse(201, memberSchema)
  async invite(
    @CurrentTenant() context: TenantContext,
    @Body({ schema: inviteSchema }) body: Invite,
  ): Promise<MemberDto> {
    const result = await this.tenancy.invite(context, body);
    return result.ok ? toMember(result.value) : httpError(result.error);
  }

  @Patch("members/:userId")
  @HttpCode(204)
  async updateMember(
    @CurrentTenant() context: TenantContext,
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body({ schema: updateMemberSchema }) body: UpdateMember,
  ): Promise<void> {
    const result = await this.tenancy.setAdmin(context, userId, body.version, body.isAdmin);
    if (!result.ok) {
      httpError(result.error);
    }
  }

  @Delete("members/:userId")
  @HttpCode(204)
  async removeMember(
    @CurrentTenant() context: TenantContext,
    @Param("userId", ParseUUIDPipe) userId: string,
  ): Promise<void> {
    const result = await this.tenancy.removeMember(context, userId);
    if (!result.ok) {
      httpError(result.error);
    }
  }

  @Post("members/:userId/sign-in-link")
  @HttpCode(204)
  async resendSignInLink(
    @CurrentTenant() context: TenantContext,
    @Param("userId", ParseUUIDPipe) userId: string,
  ): Promise<void> {
    const result = await this.tenancy.resendSignInLink(context, userId);
    if (!result.ok) {
      httpError(result.error);
    }
  }

  /** Planer, Unternehmer oder Lesezugriff einem Projekt zuweisen (FA-104). */
  @Put("projects/:projectId/members/:userId")
  @HttpCode(204)
  async assign(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body({ schema: projectAccessSchema }) body: ProjectAccessBody,
  ): Promise<void> {
    const result = await this.tenancy.assignToProject(context, projectId, userId, body.access);
    if (!result.ok) {
      httpError(result.error);
    }
  }

  @Delete("projects/:projectId/members/:userId")
  @HttpCode(204)
  async unassign(
    @CurrentTenant() context: TenantContext,
    @Param("projectId", ParseUUIDPipe) projectId: string,
    @Param("userId", ParseUUIDPipe) userId: string,
  ): Promise<void> {
    const result = await this.tenancy.assignToProject(context, projectId, userId, undefined);
    if (!result.ok) {
      httpError(result.error);
    }
  }
}
