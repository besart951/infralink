import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

// Generierte Dateien, Dokumentation, Design-System-Kopie und Agent-Skills werden nicht formatiert oder gelintet.
const ignorePatterns = [
  "packages/api-client/src/schema.ts",
  "packages/api-client/openapi.json",
  "docs/**",
  ".agents/**",
  ".claude/**",
  "AGENTS.md",
  "CLAUDE.md",
  "skills-lock.json",
];

export default defineConfig({
  fmt: { ignorePatterns },
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: [...cloudflare.ignorePatterns, ...ignorePatterns],
    options: { typeCheck: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "no-console": ["error", { allow: ["error"] }],
      "typescript/no-non-null-assertion": "error",
      "typescript/no-explicit-any": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    overrides: [
      {
        // NestJS liest Konstruktortypen zur Laufzeit (emitDecoratorMetadata): injizierte Klassen
        // dürfen nicht als reine Typ-Imports entfernt werden.
        files: ["apps/api/**/*.ts"],
        rules: { "typescript/consistent-type-imports": "off" },
      },
    ],
  },
  run: {
    cache: true,
  },
  test: {
    // Jedes Paket testet mit seiner eigenen Konfiguration (z. B. jsdom in apps/web).
    projects: ["apps/*", "packages/*"],
  },
});
