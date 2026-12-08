import { defineConfig } from "drizzle-kit";

// Migrationen erzeugen: `vp run --filter @infralink/api db:generate`. Generiertes SQL immer lesen.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env["DATABASE_URL"] ?? "" },
  strict: true,
  verbose: true,
});
