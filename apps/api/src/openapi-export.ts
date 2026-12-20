import "reflect-metadata";
import { writeFile } from "node:fs/promises";
import { createOpenApiDocument } from "./http/configure-app.ts";
import { createDocumentationApp } from "./http/documentation-app.ts";

/**
 * Schreibt die OpenAPI-Beschreibung nach `packages/api-client/openapi.json`; daraus entsteht der Client.
 * Aufruf: `vp run --filter @infralink/api openapi:export`.
 */
const target = process.argv[2];
if (target === undefined) {
  console.error("Zieldatei fehlt");
  process.exit(1);
}
const app = await createDocumentationApp({ development: true });
await writeFile(target, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
