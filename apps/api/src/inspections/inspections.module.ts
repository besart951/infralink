import { Module } from "@nestjs/common";
import { HandoversModule } from "../handovers/handovers.module.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { InspectionsController } from "./inspections.controller.ts";
import { InspectionsService } from "./inspections.service.ts";
import { InspectionAccess } from "./inspection-access.ts";
import { InspectionsRepository } from "./inspections.repository.ts";
@Module({
  imports: [HandoversModule, TenancyModule],
  providers: [
    ControllerRepository,
    EngineeringRepository,
    InspectionsRepository,
    InspectionAccess,
    InspectionsService,
  ],
  controllers: [InspectionsController],
  exports: [InspectionAccess, InspectionsRepository],
})
export class InspectionsModule {}
