import { Module } from "@nestjs/common";
import { AcceptanceModule } from "../acceptance/acceptance.module.ts";
import { HandoversModule } from "../handovers/handovers.module.ts";
import { DevicesModule } from "../devices/devices.module.ts";
import { ProjectTemplatesModule } from "../project-templates/project-templates.module.ts";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ReviewController } from "./review.controller.ts";
import { ReviewRepository } from "./review.repository.ts";
import { ReviewService } from "./review.service.ts";

/** Prüfen, Freigeben, Abnehmen, Revisionen, Historie, Kommentare (M9): Pflichtenheft 2.4 und 4.7. */
@Module({
  imports: [
    TenancyModule,
    DevicesModule,
    ProjectTemplatesModule,
    HandoversModule,
    AcceptanceModule,
  ],
  controllers: [ReviewController],
  providers: [ControllerRepository, FieldDeviceRepository, ReviewRepository, ReviewService],
  exports: [ReviewRepository],
})
export class ReviewModule {}
