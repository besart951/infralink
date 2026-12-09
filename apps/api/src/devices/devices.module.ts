import { Module } from "@nestjs/common";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { BuildingGroupIwsRepository } from "../structure/building-group.repository.ts";
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import { IwsCodeRepository } from "../structure/iws-code.repository.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { PlantRepository, RoomRepository } from "../structure/plant.repository.ts";
import { ProjectTemplateRepository } from "../project-templates/project-template.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { FieldDeviceController } from "./field-device.controller.ts";
import { FieldDeviceRepository } from "./field-device.repository.ts";
import { FieldDeviceService } from "./field-device.service.ts";

/** Feldgeräte und BACnet-Objekte (M7): Pflichtenheft 4.5 und 4.6. */
@Module({
  imports: [TenancyModule],
  controllers: [FieldDeviceController],
  providers: [
    B4RequestRepository,
    BuildingGroupIwsRepository,
    CabinetRepository,
    CatalogRepository,
    ControllerRepository,
    FieldDeviceRepository,
    FieldDeviceService,
    IwsCodeRepository,
    LockRepository,
    MstpRepository,
    ObjectNameRepository,
    PlantRepository,
    ProjectRepository,
    ProjectTemplateRepository,
    RoomRepository,
  ],
  exports: [FieldDeviceService],
})
export class DevicesModule {}
