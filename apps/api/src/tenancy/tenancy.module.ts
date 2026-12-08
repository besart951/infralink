import { Module } from "@nestjs/common";
import { AccountRepository } from "./account.repository.ts";
import { CompanyRepository } from "./company.repository.ts";
import { MemberRepository } from "./member.repository.ts";
import { SignInLinks } from "./sign-in-links.ts";
import { AccountController, TenancyController } from "./tenancy.controller.ts";
import { TenancyService } from "./tenancy.service.ts";
import { TenantGuard } from "./tenant-context.ts";
import { TenantRepository } from "./tenant.repository.ts";

/** Mandantenkontext, Firmen, Mitarbeitende und Projektzuweisungen (M3, ADR 0003). */
@Module({
  controllers: [AccountController, TenancyController],
  providers: [
    AccountRepository,
    CompanyRepository,
    MemberRepository,
    SignInLinks,
    TenancyService,
    TenantGuard,
    TenantRepository,
  ],
  exports: [AccountRepository, TenantGuard],
})
export class TenancyModule {}
