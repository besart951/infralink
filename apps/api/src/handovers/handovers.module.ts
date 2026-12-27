import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { FunctionsModule } from "../functions/functions.module.ts";
import { HardwareModule } from "../hardware/hardware.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { SchematicRepository } from "../schematics/schematic.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import { HandoversController } from "./handovers.controller.ts";
import { HandoversService } from "./handovers.service.ts";
import { HandoversRepository } from "./handovers.repository.ts";

@Module({
  imports: [DevicesModule, HardwareModule, FunctionsModule, TenancyModule],
  controllers: [HandoversController],
  providers: [
    SchematicRepository,
    ControllerRepository,
    MstpRepository,
    EngineeringRepository,
    HandoversRepository,
    HandoversService,
  ],
  exports: [HandoversService, HandoversRepository],
})
export class HandoversModule {}
