import { Module } from "@nestjs/common";
import { StructureModule } from "../structure/structure.module.ts";
import { TenancyModule } from "../tenancy/tenancy.module.ts";
import { ImportsController } from "./imports.controller.ts";
import { PlantDatabaseImportRepository } from "./plant-database.repository.ts";
import { PlantDatabaseService } from "./plant-database.service.ts";

/** Importe (Pflichtenheft 6): Anlagedatenbank (M5); B5-Dateien folgen. */
@Module({
  imports: [TenancyModule, StructureModule],
  controllers: [ImportsController],
  providers: [PlantDatabaseImportRepository, PlantDatabaseService],
})
export class ImportsModule {}
