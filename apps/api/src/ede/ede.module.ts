import { Module } from "@nestjs/common";
import { GmsController } from "./gms.controller.ts";
import { GmsRepository } from "./gms.repository.ts";
import { GmsService } from "./gms.service.ts";
import { DeliveriesController } from "./deliveries.controller.ts";
import { DeliveriesService } from "./deliveries.service.ts";
import { DeliveryRepository } from "./deliveries.repository.ts";
import { MemberRepository } from "../tenancy/member.repository.ts";
import { ReviewModule } from "../review/review.module.ts";
import { DevicesModule } from "../devices/devices.module.ts";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { InstanceRepository } from "./instances.repository.ts";
import { InstancesService } from "./instances.service.ts";
import { InstancesController } from "./instances.controller.ts";

@Module({
  imports: [DevicesModule, TenancyModule, ReviewModule],
  controllers: [InstancesController, DeliveriesController, GmsController],
  providers: [
    DeliveriesService,
    GmsService,
    GmsRepository,
    DeliveryRepository,
    MemberRepository,
    InstanceRepository,
    InstancesService,
    ControllerRepository,
    LockRepository,
    FieldDeviceRepository,
  ],
})
export class EdeModule {}
