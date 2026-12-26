import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { SchematicController, DeviceSiteController } from "./schematic.controller.ts";
import { SchematicRepository } from "./schematic.repository.ts";
import { SchematicService } from "./schematic.service.ts";

@Module({
  imports: [TenancyModule, DevicesModule],
  controllers: [SchematicController, DeviceSiteController],
  providers: [
    ObjectNameRepository,
    LockRepository,
    ProjectRepository,
    SchematicRepository,
    SchematicService,
  ],
})
export class SchematicsModule {}
