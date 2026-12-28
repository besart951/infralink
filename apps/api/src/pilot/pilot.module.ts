import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { PilotController } from "./pilot.controller.ts";
import { PilotService } from "./pilot.service.ts";
import { PilotRepository } from "./pilot.repository.ts";

@Module({
  imports: [TenancyModule],
  controllers: [PilotController],
  providers: [PilotService, PilotRepository],
})
export class PilotModule {}
