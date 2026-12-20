import "reflect-metadata";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vite-plus/test";
import { createOpenApiDocument } from "../src/http/configure-app.ts";
import { createDocumentationApp } from "../src/http/documentation-app.ts";

describe("OpenAPI-Beschreibung im API-Client ist aktuell (ADR 0002)", () => {
  test("FA-103 – ohne lokale Entwicklungsanmeldung fehlt der Endpunkt in der laufenden API", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    expect(document.paths["/dev/auth/sign-in"]).toBeUndefined();
  });
  test("packages/api-client/openapi.json entspricht den Endpunkten", async () => {
    const app = await createDocumentationApp({ development: true });
    const document = createOpenApiDocument(app);
    await app.close();
    expect(document.paths["/dev/auth/sign-in"]?.post?.tags).toContain("Nur lokale Entwicklung");
    const committed = await readFile(
      new URL("../../../packages/api-client/openapi.json", import.meta.url),
      "utf8",
    );
    // Abweichung? `vp run --filter @infralink/api openapi:export` und `vp run --filter @infralink/api-client generate`.
    expect(committed).toBe(`${JSON.stringify(document, null, 2)}\n`);
  });
});
