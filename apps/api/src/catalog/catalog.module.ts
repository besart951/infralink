import { Module } from "@nestjs/common";
import { ProjectRepository } from "../structure/project.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { B4RequestRepository, CatalogUsageRepository } from "./catalog-usage.repository.ts";
import { CatalogController } from "./catalog.controller.ts";
import { CatalogRepository } from "./catalog.repository.ts";
import { CatalogService } from "./catalog.service.ts";

/** Kataloge und Vorlagen (M6): Versionen, Import der Mastervorlage, B4-Einträge und -Anträge, veraltete Geräte. */
@Module({
  imports: [TenancyModule],
  controllers: [CatalogController],
  providers: [
    B4RequestRepository,
    CatalogRepository,
    CatalogService,
    CatalogUsageRepository,
    ProjectRepository,
  ],
})
export class CatalogModule {}
