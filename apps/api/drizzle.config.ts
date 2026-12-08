import { defineConfig } from "drizzle-kit";

// Migrationen erzeugen: `vp run --filter @infralink/api db:generate`. Generiertes SQL immer lesen.
// Nie `drizzle-kit push`: Rollen, Policies und Trigger stehen in eigenen SQL-Migrationen (0001) und gingen verloren.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env["MIGRATION_DATABASE_URL"] ?? "" },
  strict: true,
  verbose: true,
});
