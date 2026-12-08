import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { createDocumentationApp } from "../src/http/documentation-app.ts";

describe("GET /health ohne Anmeldung", () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createDocumentationApp();
  });

  afterAll(async () => {
    await app.close();
  });

  test("antwortet mit status ok (Dependency Injection über Decorator-Metadaten)", async () => {
    const response = await request(app.getHttpServer()).get("/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
});
