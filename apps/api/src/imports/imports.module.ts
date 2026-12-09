import { Module } from "@nestjs/common";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { DevicesModule } from "../devices/devices.module.ts";
import { ProjectTemplatesModule } from "../project-templates/project-templates.module.ts";
import {
  BuildingGroupIwsRepository,
  BuildingGroupRepository,
} from "../structure/building-group.repository.ts";
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import { IwsCodeRepository } from "../structure/iws-code.repository.ts";
import { PlantRepository, RoomRepository } from "../structure/plant.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { B5ImportController } from "./b5-import.controller.ts";
import { B5ImportRepository } from "./b5-import.repository.ts";
import { B5ImportService } from "./b5-import.service.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { StructureModule } from "../structure/structure.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ImportsController } from "./imports.controller.ts";
import { PlantDatabaseImportRepository } from "./plant-database.repository.ts";
import { PlantDatabaseService } from "./plant-database.service.ts";

/** Importe (Pflichtenheft 6): Anlagedatenbank (6.1) und B5-Dateien (6.2, ADR 0007). */
@Module({
  imports: [TenancyModule, StructureModule, DevicesModule, ProjectTemplatesModule],
  controllers: [ImportsController, B5ImportController],
  providers: [
    PlantDatabaseImportRepository,
    PlantDatabaseService,
    B4RequestRepository,
    B5ImportRepository,
    B5ImportService,
    BuildingGroupIwsRepository,
    BuildingGroupRepository,
    CabinetRepository,
    CatalogRepository,
    ControllerRepository,
    IwsCodeRepository,
    LockRepository,
    MstpRepository,
    PlantRepository,
    ProjectRepository,
    RoomRepository,
  ],
})
export class ImportsModule {}
