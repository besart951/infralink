import { Module } from "@nestjs/common";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import {
  BuildingGroupIwsRepository,
  BuildingGroupRepository,
} from "./building-group.repository.ts";
import { CabinetRepository } from "./cabinet.repository.ts";
import { CatalogRangeRepository } from "./catalog-ranges.repository.ts";
import { ControllerRepository, MstpRepository } from "./controller.repository.ts";
import { CountsRepository } from "./counts.repository.ts";
import { IwsCodeRepository } from "./iws-code.repository.ts";
import { ObjectNameRepository } from "./object-names.repository.ts";
import { PlantRepository, RoomRepository } from "./plant.repository.ts";
import { ProjectRepository } from "./project.repository.ts";
import { ProjectService } from "./project.service.ts";
import { ProjectController, StructureController } from "./structure.controller.ts";
import { StructureService } from "./structure.service.ts";

/** Struktur und Projekte (M5): Gebäudegruppen bis MS/TP-Geräte, FA-201 bis FA-210, FA-301 bis FA-304. */
@Module({
  imports: [TenancyModule],
  controllers: [StructureController, ProjectController],
  providers: [
    BuildingGroupIwsRepository,
    BuildingGroupRepository,
    CabinetRepository,
    CatalogRangeRepository,
    ControllerRepository,
    CountsRepository,
    FieldDeviceRepository,
    LockRepository,
    IwsCodeRepository,
    MstpRepository,
    ObjectNameRepository,
    PlantRepository,
    ProjectRepository,
    ProjectService,
    RoomRepository,
    StructureService,
  ],
  exports: [ObjectNameRepository, StructureService],
})
export class StructureModule {}
