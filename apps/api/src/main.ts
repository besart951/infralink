import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.ts";
import { readSettings } from "./config/app-settings.ts";
import { configureApp, serveOpenApi } from "./http/configure-app.ts";

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const settings = readSettings(process.env);
  // Better Auth liest den Body selbst; nestjs-better-auth setzt die Parser für alle anderen Routen wieder.
  const app = await NestFactory.create(AppModule.register({ settings }), { bodyParser: false });
  configureApp(app);
  serveOpenApi(app);
  app.enableShutdownHooks();
  const port = Number(process.env["PORT"] ?? DEFAULT_PORT);
  await app.listen(port);
}

await bootstrap();
