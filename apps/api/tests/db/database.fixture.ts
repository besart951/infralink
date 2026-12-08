import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { DatabaseConnection } from "../../src/db/database.ts";
import { connectDatabase } from "../../src/db/database.ts";
import { runMigrations } from "../../src/db/migrate.ts";
import { FZAG_NAMING_SCHEME } from "@infralink/domain";

export type TestDatabase = {
  readonly app: DatabaseConnection;
  /** Eigentümerrolle: umgeht RLS, nur für Testdaten und Prüfungen. */
  readonly admin: pg.Pool;
  readonly tenantA: string;
  readonly tenantB: string;
  stop(): Promise<void>;
};

const APP_PASSWORD = "app-test-only";

/**
 * Echtes PostgreSQL in Docker (ADR 0002, Testcontainers): Migrationen als Eigentümer,
 * Anwendung als Rolle `infralink_app` ohne BYPASSRLS, zwei Mandanten.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    "postgres:18-alpine",
  ).start();
  const ownerUrl = container.getConnectionUri();
  await runMigrations(ownerUrl);

  const admin = new pg.Pool({ connectionString: ownerUrl });
  await admin.query(`alter role infralink_app with login password '${APP_PASSWORD}'`);
  const scheme = JSON.stringify(FZAG_NAMING_SCHEME);
  const { rows } = await admin.query<{ id: string }>(
    "insert into tenant (name, naming_scheme) values ('FZAG', $1), ('Anderer Bauherr', $1) returning id",
    [scheme],
  );
  const [tenantA, tenantB] = rows.map((row) => row.id);
  if (tenantA === undefined || tenantB === undefined) {
    throw new Error("Testmandanten fehlen");
  }

  const appUrl = new URL(ownerUrl);
  appUrl.username = "infralink_app";
  appUrl.password = APP_PASSWORD;
  const app = connectDatabase(appUrl.toString());

  return {
    app,
    admin,
    tenantA,
    tenantB,
    async stop() {
      await app.pool.end();
      await admin.end();
      await container.stop();
    },
  };
}
