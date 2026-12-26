import { defineConfig } from "vite-plus";

// Legacy-Decorators mit Metadaten für die Dependency Injection von NestJS kommen aus tsconfig.json
// (experimentalDecorators, emitDecoratorMetadata); Oxc liest sie für Tests und Build (ADR 0002).
export default defineConfig({
  pack: {
    entry: [
      "src/main.ts",
      "src/migrate-cli.ts",
      "src/monitor-cli.ts",
      "src/tenant-cli.ts",
      "src/seed-cli.ts",
      "src/openapi-export.ts",
      "src/plan-pdf-worker.ts",
    ],
    platform: "node",
    format: "esm",
    dts: false,
    // Die Fachlogik wird aus dem Quellcode mitgebündelt.
    deps: { alwaysBundle: ["@infralink/domain"] },
  },
  test: {
    environment: "node",
    // Datenbanktests starten PostgreSQL in Docker (Testcontainers).
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
