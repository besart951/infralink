import type { Request, Response, NextFunction } from "express";
import { json, Router } from "express";
import type { INestApplication } from "@nestjs/common";
import { StandardSchemaValidationPipe } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { ApiExceptionFilter } from "./api-exception.filter.ts";

/** Kapitel 7.5. Keine dynamischen Pfade, Parameter, Konten oder Inhalte in den Betriebsdaten. */
export function monitorRequests(
  app: INestApplication,
  record: (value: { event: "http"; method: string; status: number; durationMs: number }) => void,
) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    res.once("close", () => {
      record({
        event: "http",
        method: ["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD", "OPTIONS"].includes(req.method)
          ? req.method
          : "OTHER",
        status: res.writableFinished ? res.statusCode : 499,
        durationMs: Math.round(performance.now() - start),
      });
    });
    next();
  });
}

/** Validierung über Standard Schema (Zod) und einheitliches Fehlerformat für jede App-Instanz und jeden Test. */
export function configureApp(app: INestApplication): void {
  // FA-514: Bis zu 20'000 UUIDs mit Version. Für alle anderen Routen gilt das Standardlimit.
  // Separater Router, sonst hält Nest den lokalen Parser für den globalen JSON-Parser.
  const largeBodies = Router()
    // FA-821 · Sammelspeicherung mit verkleinerten Prüffotos.
    .post("/controllers/:id/inspections/:source", json({ limit: "12mb" }))
    // FA-820 · 20'000 Artikelpreise oder Projektabweichungen.
    .post("/projects/:projectId/costing/prices", json({ limit: "16mb" }))
    .put("/projects/:projectId/costing", json({ limit: "36mb" }))
    // FA-819 · Nur der atomare Projektauszug darf bis zu 20 MiB umfassen.
    .put("/projects/:projectId/materials", json({ limit: "20mb" }))
    // FA-816: Einzelne Verbindungen der gesamten SPS in einer Transaktion.
    .put("/controllers/:id/functions", json({ limit: "4mb" }))
    .post("/controllers/:id/functions/blocks", json({ limit: "2mb" }))
    .put("/controllers/:id/hardware", json({ limit: "10mb" }))
    .post("/controllers/:id/objects/bulk", json({ limit: "1mb" }))
    // FA-804 · Fundstellen und Polygone eines gesamten Plans gemeinsam speichern.
    .post("/projects/:projectId/schematics/:id/activate", json({ limit: "2mb" }))
    .put("/projects/:projectId/schematics/:id", json({ limit: "2mb" }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Express beantwortet OPTIONS sonst selbst, bevor die CORS-Prüfung des Web-Ursprungs greift.
    if (req.method === "PUT" || req.method === "POST") {
      largeBodies(req, res, next);
    } else {
      next();
    }
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
}

/** OpenAPI-Beschreibung aller Endpunkte, die dokumentierte Schnittstelle nach Kapitel 7.6. */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("InfraLink API")
    .setDescription(
      "GA-Objektliste: Struktur, Feldgeräte und BACnet-Objekte (Pflichtenheft Kapitel 7.6)",
    )
    .setVersion("0.0.0")
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** `/openapi.json` und die Ansicht unter `/docs`. */
export function serveOpenApi(app: INestApplication): void {
  SwaggerModule.setup("docs", app, () => createOpenApiDocument(app), {
    jsonDocumentUrl: "openapi.json",
  });
}

/** Browser-Zugriff nur von der Web-App, mit Cookie und allen Methoden der API (ADR 0003). */
export function configureCors(app: INestApplication, webOrigin: string): void {
  app.enableCors({
    origin: webOrigin,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-Tenant-Id"],
  });
}
