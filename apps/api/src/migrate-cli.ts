import { parseArgs } from "node:util";
import { runMigrations } from "./db/migrate.ts";

try {
  // vp run reicht das Trennzeichen vor den Optionen mit.
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === "--" ? args.slice(1) : args,
    options: {
      target: { type: "string" },
      from: { type: "string" },
      check: { type: "boolean" },
      proof: { type: "string" },
      snapshot: { type: "string" },
      backup: { type: "string" },
    },
  });
  if (!values.target || !values.from) {
    console.error(
      "Erwartetes Ziel (--target host:port/datenbank) und Ausgangsstand (--from empty oder vierstellige Nummer) angeben.",
    );
    process.exitCode = 1;
  } else {
    const result = await runMigrations(process.env["MIGRATION_DATABASE_URL"] ?? "", {
      target: values.target,
      from: values.from,
      check: values.check === true,
      proof: values.proof,
      snapshot: values.snapshot,
      backup: values.backup,
      appPassword: process.env["APP_DB_PASSWORD"],
      maintenancePassword: process.env["MAINTENANCE_DB_PASSWORD"],
    });
    if (!result.ok) {
      process.stderr.write(result.error + "\n");
      process.exitCode = 1;
    } else {
      process.stdout.write(
        values.check ? "Ziel und Ausgangsstand geprüft.\n" : "Migration abgeschlossen.\n",
      );
    }
  }
} catch {
  // Weder die URL noch abgewiesene Argumente oder den SQL-Text einer Rollenänderung ausgeben.
  console.error(
    "Migrationslauf fehlgeschlagen. Argumente, Datenbankverbindung und Migrationsstand prüfen.",
  );
  process.exitCode = 1;
}
