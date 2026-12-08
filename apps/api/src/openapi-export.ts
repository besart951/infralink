import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { writeFile } from "node:fs/promises";
import { AppModule } from "./app.module.ts";
import { configureApp, createOpenApiDocument } from "./http/configure-app.ts";

/**
 * Schreibt die OpenAPI-Beschreibung nach `packages/api-client/openapi.json`; daraus entsteht der Client.
 * Aufruf: `vp run --filter @infralink/api openapi:export`.
 */
const target = process.argv[2];
if (target === undefined) {
  console.error("Zieldatei fehlt");
  process.exit(1);
}
const app = await NestFactory.create(AppModule, { logger: false });
configureApp(app);
await app.init();
await writeFile(target, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
