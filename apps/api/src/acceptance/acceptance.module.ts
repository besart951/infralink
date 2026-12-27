import { Module } from "@nestjs/common";
import { HandoversModule } from "../handovers/handovers.module.ts";
import { InspectionsModule } from "../inspections/inspections.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { AcceptanceController } from "./acceptance.controller.ts";
import { AcceptanceService } from "./acceptance.service.ts";
import { AcceptanceRepository } from "./acceptance.repository.ts";

@Module({
  imports: [HandoversModule, InspectionsModule, TenancyModule],
  providers: [AcceptanceRepository, AcceptanceService],
  controllers: [AcceptanceController],
  exports: [AcceptanceService],
})
export class AcceptanceModule {}
