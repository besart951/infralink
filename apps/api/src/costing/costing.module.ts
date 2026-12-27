import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { MaterialsModule } from "../materials/materials.module.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { CommercialRepository } from "./commercial.repository.ts";
import { PriceBookRepository } from "./price-book.repository.ts";
import { EstimateRepository } from "./estimate.repository.ts";
import { OfferRepository } from "./offer.repository.ts";
import { CostingService } from "./costing.service.ts";
import { CostingController } from "./costing.controller.ts";
@Module({
  imports: [TenancyModule, MaterialsModule],
  providers: [
    ProjectRepository,
    ControllerRepository,
    CommercialRepository,
    PriceBookRepository,
    EstimateRepository,
    OfferRepository,
    CostingService,
  ],
  controllers: [CostingController],
})
export class CostingModule {}
