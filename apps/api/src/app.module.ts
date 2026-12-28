import type { DynamicModule, OnApplicationShutdown } from "@nestjs/common";
import { Module } from "@nestjs/common";
import { AuthModule } from "@thallesp/nestjs-better-auth";
import { createAuth } from "./auth/create-auth.ts";
import { AppSettings } from "./config/app-settings.ts";
import type { CoreOptions } from "./core.module.ts";
import { CoreModule } from "./core.module.ts";
import { DatabaseClient } from "./db/database.client.ts";
import { DevelopmentAuthModule } from "./auth/development-auth.module.ts";
import { DevelopmentSignInLinkStore } from "./auth/development-sign-in-link-store.ts";
import { HealthModule } from "./health/health.module.ts";
import { Mailer } from "./mail/mailer.ts";
import { AccountRepository } from "./tenancy/account.repository.ts";
import { CatalogModule } from "./catalog/catalog.module.ts";
import { LabelsModule } from "./labels/labels.module.ts";
import { HardwareModule } from "./hardware/hardware.module.ts";
import { FunctionsModule } from "./functions/functions.module.ts";
import { MaterialsModule } from "./materials/materials.module.ts";
import { CostingModule } from "./costing/costing.module.ts";
import { InspectionsModule } from "./inspections/inspections.module.ts";
import { DevicesModule } from "./devices/devices.module.ts";
import { ImportsModule } from "./imports/imports.module.ts";
import { RealtimeModule } from "./realtime/realtime.module.ts";
import { ReviewModule } from "./review/review.module.ts";
import { PilotModule } from "./pilot/pilot.module.ts";
import { EdeModule } from "./ede/ede.module.ts";
import { ExportsModule } from "./exports/exports.module.ts";
import { ProjectTemplatesModule } from "./project-templates/project-templates.module.ts";
import { SchematicsModule } from "./schematics/schematics.module.ts";
import { StructureModule } from "./structure/structure.module.ts";
import { TenancyModule } from "./tenancy/tenancy.module.ts";

/**
 * Wurzelmodul. Better Auth hängt unter `/api/auth` und schützt mit seinem globalen Guard jede Route;
 * öffentliche Routen tragen `@AllowAnonymous()`.
 */
@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(private readonly database: DatabaseClient) {}

  static register(options: CoreOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.register(options),
        AuthModule.forRootAsync({
          inject: [DatabaseClient, AppSettings, Mailer, DevelopmentSignInLinkStore],
          useFactory: (
            database: DatabaseClient,
            settings: AppSettings,
            mailer: Mailer,
            developmentSignInLinks: DevelopmentSignInLinkStore,
          ) => ({
            auth: createAuth(
              database.db,
              settings,
              mailer,
              new AccountRepository(),
              developmentSignInLinks,
            ),
            // CORS setzt configureCors mit allen Methoden inklusive PATCH (main.ts).
            disableTrustedOriginsCors: true,
          }),
        }),
        ...(options.settings.developmentLoginEmail === undefined ? [] : [DevelopmentAuthModule]),
        HealthModule,
        TenancyModule,
        StructureModule,
        ImportsModule,
        CatalogModule,
        DevicesModule,
        InspectionsModule,
        CostingModule,
        MaterialsModule,
        FunctionsModule,
        HardwareModule,
        LabelsModule,
        RealtimeModule,
        ReviewModule,
        ExportsModule,
        EdeModule,
        PilotModule,
        ProjectTemplatesModule,
        SchematicsModule,
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}
