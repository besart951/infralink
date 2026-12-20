import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Body, Controller, Get, Logger, Module, Post } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { apiError } from "../src/http/api-error.ts";
import { configureApp, createOpenApiDocument, monitorRequests } from "../src/http/configure-app.ts";

const renameSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  version: z.int().positive(),
});
type Rename = z.infer<typeof renameSchema>;

@Controller("probe")
class ProbeController {
  @Post()
  rename(@Body({ schema: renameSchema }) body: Rename): Rename {
    return body;
  }

  @Get("conflict")
  conflict(): never {
    throw apiError(409, "VERSION_CONFLICT", "Der Datensatz wurde inzwischen geändert.");
  }

  @Get("crash")
  crash(): never {
    throw new Error("geheimes internes Detail");
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe("Validierung und Fehlerformat (ADR 0002)", () => {
  let app: INestApplication;
  const metrics = vi.fn<Parameters<typeof monitorRequests>[1]>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    monitorRequests(app, metrics);
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  test("gültiger Body wird angenommen", async () => {
    const response = await request(app.getHttpServer())
      .post("/probe")
      .send({ name: " Dock A ", version: 1 });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ name: "Dock A", version: 1 });
  });

  test("ungültiger Body ergibt 400 mit Code VALIDATION", async () => {
    const response = await request(app.getHttpServer())
      .post("/probe")
      .send({ name: "", version: 0, extra: 1 });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ statusCode: 400, code: "VALIDATION" });
  });

  test("Fachfehler behalten Code und Klartext", async () => {
    const response = await request(app.getHttpServer()).get("/probe/conflict");
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      statusCode: 409,
      code: "VERSION_CONFLICT",
      message: "Der Datensatz wurde inzwischen geändert.",
    });
  });

  test("unerwartete Fehler verraten keine Interna", async () => {
    const response = await request(app.getHttpServer()).get("/probe/crash");
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      statusCode: 500,
      code: "INTERNAL",
      message: "Interner Fehler",
    });
  });

  test("FA-103, #96: Fehlerprotokolle enthalten weder interne Details noch URL-Parameter", async () => {
    const log = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      const response = await request(app.getHttpServer()).get("/probe/crash?token=vertraulich");
      expect(response.status).toBe(500);
      expect(log).toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/geheimes internes Detail|vertraulich/);
    } finally {
      log.mockRestore();
    }
  });

  test("#94 – HTTP-Status und Dauer ohne URL, Cookie oder Body protokollieren", async () => {
    await request(app.getHttpServer())
      .post("/probe?token=geheim")
      .set("Cookie", "abc=geheim")
      .send({ name: "geheim" });
    const metric = metrics.mock.lastCall?.[0];
    expect(metric).toEqual({
      event: "http",
      method: "POST",
      status: 400,
      durationMs: expect.any(Number),
    });
  });

  test("OpenAPI beschreibt den Body aus dem Zod-Schema (Kapitel 7.6)", () => {
    const document = createOpenApiDocument(app);
    expect(Object.keys(document.paths)).toContain("/probe");
    expect(JSON.stringify(document.paths["/probe"])).toContain("version");
  });
});
