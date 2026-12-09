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

/** Rollen, deren Passwort der Betrieb beim Start setzt (README: Datenbankrollen). */
export type LoginRole = "infralink_app" | "infralink_maintenance";

/**
 * Passwort einer Rolle setzen und Anmeldung erlauben (Betrieb, ADR 0001 Abschnitt 4): so startet die Umgebung mit
 * einem Befehl, ohne Schritt in psql. Das Passwort kommt nur aus der Umgebung.
 */
export async function setRolePassword(
  connectionString: string,
  role: LoginRole,
  password: string,
): Promise<void> {
  const { pool } = connectDatabase(connectionString);
  const client = await pool.connect();
  try {
    // ALTER ROLE nimmt keine Parameter; Rolle aus fester Liste, Passwort von pg maskiert.
    await client.query(`alter role ${role} login password ${client.escapeLiteral(password)}`);
  } finally {
    client.release();
    await pool.end();
  }
}
