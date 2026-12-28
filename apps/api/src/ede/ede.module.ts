import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { InstanceRepository } from "./instances.repository.ts";
import { InstancesService } from "./instances.service.ts";
import { InstancesController } from "./instances.controller.ts";

@Module({
  imports: [DevicesModule, TenancyModule],
  controllers: [InstancesController],
  providers: [
    InstanceRepository,
    InstancesService,
    ControllerRepository,
    LockRepository,
    FieldDeviceRepository,
  ],
})
export class EdeModule {}
