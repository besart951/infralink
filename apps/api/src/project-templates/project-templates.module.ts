import { Module } from "@nestjs/common";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ProjectTemplateController } from "./project-template.controller.ts";
import { ProjectTemplateRepository } from "./project-template.repository.ts";
import { ProjectTemplateService } from "./project-template.service.ts";

/** Projektvorlagen (FA-409 bis FA-413, ADR 0006). */
@Module({
  imports: [TenancyModule],
  controllers: [ProjectTemplateController],
  providers: [
    B4RequestRepository,
    CatalogRepository,
    ProjectRepository,
    ProjectTemplateRepository,
    ProjectTemplateService,
  ],
  exports: [ProjectTemplateRepository, ProjectTemplateService],
})
export class ProjectTemplatesModule {}
