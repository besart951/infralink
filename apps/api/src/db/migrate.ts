import { migrate } from "drizzle-orm/node-postgres/migrator";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { connectDatabase } from "./database.ts";

/**
 * Ordner `apps/api/drizzle`: aus dem Quellcode (`src/db`) zwei Ebenen höher, aus dem Build (`dist`) eine.
 */
const MIGRATIONS_FOLDER = ["../../drizzle", "../drizzle"]
  .map((relative) => fileURLToPath(new URL(relative, import.meta.url)))
  .find((folder) => existsSync(`${folder}/meta/_journal.json`));

/**
 * Wendet alle Migrationen an. Läuft mit der Eigentümerrolle (`MIGRATION_DATABASE_URL`), nie mit der Rolle der
 * Anwendung; destruktive Migrationen nur nach Freigabe (AGENTS.md).
 */
export async function runMigrations(
  connectionString: string,
  migrationsFolder = MIGRATIONS_FOLDER,
): Promise<void> {
  if (migrationsFolder === undefined) {
    throw new Error("Ordner apps/api/drizzle mit den Migrationen nicht gefunden");
  }
  const { db, pool } = connectDatabase(connectionString);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
