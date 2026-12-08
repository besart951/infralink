import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.ts";
import { configureApp, serveOpenApi } from "./http/configure-app.ts";

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  serveOpenApi(app);
  app.enableShutdownHooks();
  const port = Number(process.env["PORT"] ?? DEFAULT_PORT);
  await app.listen(port);
}

await bootstrap();
