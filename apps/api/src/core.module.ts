import type { DynamicModule } from "@nestjs/common";
import { Global, Module } from "@nestjs/common";
import { AppSettings } from "./config/app-settings.ts";
import { DatabaseClient } from "./db/database.client.ts";
import { connectDatabase } from "./db/database.ts";
import { DevelopmentSignInLinkStore } from "./auth/development-sign-in-link-store.ts";
import { LogMailer, Mailer, SmtpMailer } from "./mail/mailer.ts";

export type CoreOptions = {
  readonly settings: AppSettings;
  /** Für Tests: eigener Mailer statt SMTP. */
  readonly mailer?: Mailer;
};

function defaultMailer(settings: AppSettings): Mailer {
  return settings.smtp === undefined
    ? new LogMailer()
    : new SmtpMailer(settings.smtp, settings.mailFrom);
}

/** Einstellungen, Datenbank und Mailer für alle Module. */
@Global()
@Module({})
export class CoreModule {
  static register(options: CoreOptions): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: AppSettings, useValue: options.settings },
        DevelopmentSignInLinkStore,
        {
          provide: DatabaseClient,
          useFactory: () => new DatabaseClient(connectDatabase(options.settings.databaseUrl)),
        },
        { provide: Mailer, useValue: options.mailer ?? defaultMailer(options.settings) },
      ],
      exports: [AppSettings, DatabaseClient, DevelopmentSignInLinkStore, Mailer],
    };
  }
}
