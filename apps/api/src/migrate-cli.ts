import type { LoginRole } from "./db/migrate.ts";
import { runMigrations, setRolePassword } from "./db/migrate.ts";

/** `vp run --filter @infralink/api db:migrate`: Migrationen mit der Eigentümerrolle anwenden. */
const url = process.env["MIGRATION_DATABASE_URL"];
if (url === undefined || url === "") {
  console.error("MIGRATION_DATABASE_URL fehlt (siehe .env.example).");
  process.exit(1);
}
await runMigrations(url);

// Optional im Betrieb (compose.prod.yaml): Anmeldung der Rollen mit Passwörtern aus der Umgebung.
const passwords: ReadonlyArray<readonly [LoginRole, string | undefined]> = [
  ["infralink_app", process.env["APP_DB_PASSWORD"]],
  ["infralink_maintenance", process.env["MAINTENANCE_DB_PASSWORD"]],
];
for (const [role, password] of passwords) {
  if (password !== undefined && password !== "") {
    await setRolePassword(url, role, password);
    process.stdout.write(`Passwort der Rolle ${role} gesetzt.\n`);
  }
}
