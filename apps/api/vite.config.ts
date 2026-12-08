import { defineConfig } from "vite-plus";

// Legacy-Decorators mit Metadaten für die Dependency Injection von NestJS kommen aus tsconfig.json
// (experimentalDecorators, emitDecoratorMetadata); Oxc liest sie für Tests und Build (ADR 0002).
export default defineConfig({
  pack: {
    entry: ["src/main.ts"],
    platform: "node",
    format: "esm",
    dts: false,
  },
  test: {
    environment: "node",
  },
});
