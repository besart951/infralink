import "reflect-metadata";
import { readFile } from "node:fs/promises";
import { NestFactory } from "@nestjs/core";
import { describe, expect, test } from "vite-plus/test";
import { AppModule } from "../src/app.module.ts";
import { configureApp, createOpenApiDocument } from "../src/http/configure-app.ts";

describe("OpenAPI-Beschreibung im API-Client ist aktuell (ADR 0002)", () => {
  test("packages/api-client/openapi.json entspricht den Endpunkten", async () => {
    const app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.init();
    const document = createOpenApiDocument(app);
    await app.close();
    const committed = await readFile(
      new URL("../../../packages/api-client/openapi.json", import.meta.url),
      "utf8",
    );
    // Abweichung? `vp run --filter @infralink/api openapi:export` und `vp run --filter @infralink/api-client generate`.
    expect(committed).toBe(`${JSON.stringify(document, null, 2)}\n`);
  });
});
