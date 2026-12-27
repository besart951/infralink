import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import { FunctionsController } from "./functions.controller.ts";
import { FunctionBlockRepository } from "./function-block.repository.ts";
import { FunctionsRepository } from "./functions.repository.ts";
import { FunctionsService } from "./functions.service.ts";

@Module({
  imports: [DevicesModule, TenancyModule],
  providers: [
    FunctionBlockRepository,
    ControllerRepository,
    EngineeringRepository,
    FunctionsRepository,
    FunctionsService,
  ],
  controllers: [FunctionsController],
  exports: [FunctionsRepository, FunctionBlockRepository],
})
export class FunctionsModule {}
