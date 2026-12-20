import { Module } from "@nestjs/common";
import { CatalogRepository } from "../catalog/catalog.repository.ts";
import { DevicesModule } from "../devices/devices.module.ts";
import { ReviewModule } from "../review/review.module.ts";
import { CabinetRepository } from "../structure/cabinet.repository.ts";
import { AccountRepository } from "../tenancy/account.repository.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ExportDataRepository } from "./export-data.repository.ts";
import { ExportJobRepository } from "./export-job.repository.ts";
import { ExportWorker } from "./export.worker.ts";
import { ExportsController } from "./exports.controller.ts";
import { ExportsService } from "./exports.service.ts";

/** Exporte B5-Excel, CSV und Mandanten-JSON als Hintergrundaufträge (Pflichtenheft Kapitel 6, ADR 0005). */
@Module({
  imports: [TenancyModule, DevicesModule, ReviewModule],
  controllers: [ExportsController],
  providers: [
    AccountRepository,
    CatalogRepository,
    CabinetRepository,
    ExportDataRepository,
    ExportJobRepository,
    ExportsService,
    ExportWorker,
  ],
})
export class ExportsModule {}
