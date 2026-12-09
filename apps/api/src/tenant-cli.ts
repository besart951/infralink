import { parseArgs } from "node:util";
import pg from "pg";
import { createTenant } from "./db/bootstrap.ts";

/**
 * Ersten Mandanten mit Mandanten-Admin anlegen (Betrieb, README «Produktion»), mit der Eigentümerrolle:
 *   docker compose -f compose.prod.yaml --env-file .env.production run --rm migrate \
 *     node dist/tenant-cli.mjs --tenant "Flughafen Zürich AG" --company "FZAG MTE" \
 *     --email anna.muster@zrh.ch --name "Anna Muster"
 */
const url = process.env["MIGRATION_DATABASE_URL"];
if (url === undefined || url === "") {
  console.error("MIGRATION_DATABASE_URL fehlt (siehe .env.example).");
  process.exit(1);
}
const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    company: { type: "string" },
    email: { type: "string" },
    name: { type: "string" },
  },
});
const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  const result = await createTenant(pool, {
    tenant: values.tenant ?? "",
    company: values.company ?? "",
    email: values.email ?? "",
    name: values.name ?? "",
  });
  if (result.ok) {
    process.stdout.write(
      `Mandant ${result.value.tenantId} angelegt; ${values.email ?? ""} meldet sich als Mandanten-Admin an.\n`,
    );
  } else {
    console.error(
      result.error.code === "TENANT_EXISTS"
        ? "Ein Mandant mit diesem Namen besteht schon."
        : `Angabe --${result.error.field} fehlt oder ist ungültig.`,
    );
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
