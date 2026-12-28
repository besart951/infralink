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
  test("PR-18, FA-703 · Seitenparameter sind ganze Zahlen in den Grenzen der Schnittstelle", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    for (const path of ["/controllers/{id}/deviations", "/revisions/{id}/compare"]) {
      expect(document.paths[path]?.get?.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "offset",
            in: "query",
            schema: expect.objectContaining({ type: "integer", minimum: 0 }),
          }),
          expect.objectContaining({
            name: "limit",
            in: "query",
            schema: expect.objectContaining({ type: "integer", minimum: 1, maximum: 200 }),
          }),
        ]),
      );
    }
  });
  test("FA-801 · PDF und Planstand sind Pflichtfelder in OpenAPI", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    // Nest reflektiert die Body-Pipe. Auch der separat gelesene Dateiteil ist Pflicht.
    expect(document.paths["/projects/{projectId}/schematics"]?.post?.requestBody).toMatchObject({
      content: {
        "multipart/form-data": {
          schema: {
            required: expect.arrayContaining(["file", "drawing"]),
            properties: { file: { type: "string", format: "binary" }, drawing: { type: "string" } },
          },
        },
      },
    });
  });
  test("T-32 · Bei Vorschau und Übernahme sind Auszug und Herkunft Pflicht", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    for (const [task, required] of [
      ["preview", ["file", "source"]],
      ["apply", ["file", "source", "decision"]],
    ] as const) {
      expect(
        document.paths["/controllers/{id}/instances/" + task]?.post?.requestBody,
      ).toMatchObject({
        content: {
          "multipart/form-data": {
            schema: {
              required,
              properties: {
                file: { type: "string", format: "binary" },
                source: { type: "string" },
              },
            },
          },
        },
      });
    }
  });
  test("T-33 · Die vier CSV-Dateien sind als binäres ZIP dokumentiert", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    expect(
      document.paths["/controllers/{id}/ede/{version}/file"]?.get?.responses?.["200"],
    ).toMatchObject({
      content: { "application/zip": { schema: { type: "string", format: "binary" } } },
    });
  });
  test("T-34 · Der Rückauszug und beim Protokollieren der Entscheid sind Pflicht", async () => {
    const app = await createDocumentationApp();
    const document = createOpenApiDocument(app);
    await app.close();
    for (const [part, required] of [
      ["/preview", ["file"]],
      ["", ["file", "decision"]],
    ] as const) {
      expect(
        document.paths["/controllers/{id}/ede/{version}/gms" + part]?.post?.requestBody,
      ).toMatchObject({
        content: {
          "multipart/form-data": {
            schema: { required, properties: { file: { type: "string", format: "binary" } } },
          },
        },
      });
    }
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
