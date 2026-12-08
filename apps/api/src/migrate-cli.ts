import { runMigrations } from "./db/migrate.ts";

/** `vp run --filter @infralink/api db:migrate`: Migrationen mit der Eigentümerrolle anwenden. */
const url = process.env["MIGRATION_DATABASE_URL"];
if (url === undefined || url === "") {
  console.error("MIGRATION_DATABASE_URL fehlt (siehe .env.example).");
  process.exit(1);
}
await runMigrations(url);
