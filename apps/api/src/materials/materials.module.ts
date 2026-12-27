import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { SchematicRepository } from "../schematics/schematic.repository.ts";
import { MaterialsController } from "./materials.controller.ts";
import { ArticleRepository } from "./article.repository.ts";
import { MaterialsRepository } from "./materials.repository.ts";
import { MaterialsService } from "./materials.service.ts";

@Module({
  imports: [TenancyModule],
  providers: [
    ArticleRepository,
    ProjectRepository,
    ObjectNameRepository,
    SchematicRepository,
    MaterialsRepository,
    MaterialsService,
  ],
  controllers: [MaterialsController],
  exports: [MaterialsRepository],
})
export class MaterialsModule {}
