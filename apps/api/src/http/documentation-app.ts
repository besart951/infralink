import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module.ts";
import { readSettings } from "../config/app-settings.ts";
import { configureApp } from "./configure-app.ts";

/**
 * App nur für die OpenAPI-Beschreibung (Export und Aktualitätstest). Die Platzhalter verbinden nie:
 * der Pool öffnet erst bei der ersten Abfrage eine Verbindung.
 */
export async function createDocumentationApp({
  development = false,
}: { readonly development?: boolean } = {}): Promise<INestApplication> {
  const settings = readSettings({
    // Der Client kennt auch die nur lokal registrierte Route. Die Laufzeit entscheidet weiterhin separat.
    NODE_ENV: development ? "development" : "test",
    DEV_AUTO_LOGIN_EMAIL: development ? "documentation@example.test" : undefined,
    DATABASE_URL: "postgres://documentation@127.0.0.1:1/none",
    BETTER_AUTH_SECRET: "documentation-only-secret-documentation-only",
    BETTER_AUTH_URL: "http://localhost:3000",
    WEB_ORIGIN: "http://localhost:5173",
  });
  const app = await NestFactory.create(AppModule.register({ settings }), {
    logger: false,
    bodyParser: false,
  });
  configureApp(app);
  await app.init();
  return app;
}
