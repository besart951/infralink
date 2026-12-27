import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { HardwareController } from "./hardware.controller.ts";
import { HardwareRepository } from "./hardware.repository.ts";
import { HardwareService } from "./hardware.service.ts";
@Module({
  imports: [DevicesModule, TenancyModule],
  providers: [HardwareRepository, HardwareService, ControllerRepository],
  controllers: [HardwareController],
  exports: [HardwareRepository],
})
export class HardwareModule {}
