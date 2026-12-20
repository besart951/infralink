import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.ts";
import { readSettings } from "./config/app-settings.ts";
import {
  configureApp,
  configureCors,
  monitorRequests,
  serveOpenApi,
} from "./http/configure-app.ts";

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const settings = readSettings(process.env);
  // Better Auth liest den Body selbst; nestjs-better-auth setzt die Parser für alle anderen Routen wieder.
  const app = await NestFactory.create(AppModule.register({ settings }), { bodyParser: false });
  if (process.env["NODE_ENV"] === "production") {
    monitorRequests(app, (sample) => process.stdout.write(JSON.stringify(sample) + "\n"));
  }
  configureApp(app);
  configureCors(app, settings.webOrigin);
  serveOpenApi(app);
  app.enableShutdownHooks();
  const port = Number(process.env["PORT"] ?? DEFAULT_PORT);
  if (settings.developmentLoginEmail === undefined) {
    await app.listen(port);
  } else {
    await app.listen(port, new URL(settings.authUrl).hostname.replaceAll(/^\[|\]$/g, ""));
  }
}

await bootstrap();
