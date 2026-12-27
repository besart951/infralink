import { Module } from "@nestjs/common";
import { DevicesModule } from "../devices/devices.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { LabelController } from "./label.controller.ts";
import { LabelRepository } from "./label.repository.ts";
import { LabelService } from "./label.service.ts";

@Module({
  imports: [TenancyModule, DevicesModule],
  controllers: [LabelController],
  providers: [LabelRepository, LabelService],
})
export class LabelsModule {}
