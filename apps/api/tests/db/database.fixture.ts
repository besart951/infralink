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
  /** Wartungsrolle `infralink_maintenance`: Outbox aufräumen, Mandanten löschen. */
  readonly maintenance: pg.Pool;
  /** Verbindungs-URL der Anwendungsrolle, für Tests mit weiteren Login-Rollen. */
  readonly appUrl: string;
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
  const installed = await runMigrations(ownerUrl, {
    target:
      container.getHost() + ":" + container.getMappedPort(5432) + "/" + container.getDatabase(),
    from: "empty",
  });
  if (!installed.ok) {
    await container.stop();
    throw new Error(installed.error);
  }

  const admin = new pg.Pool({ connectionString: ownerUrl });
  await admin.query(`alter role infralink_app with login password '${APP_PASSWORD}'`);
  await admin.query(`alter role infralink_maintenance with login password '${APP_PASSWORD}'`);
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
  const maintenanceUrl = new URL(appUrl);
  maintenanceUrl.username = "infralink_maintenance";
  const maintenance = new pg.Pool({ connectionString: maintenanceUrl.toString() });

  return {
    app,
    admin,
    maintenance,
    appUrl: appUrl.toString(),
    tenantA,
    tenantB,
    async stop() {
      await app.pool.end();
      await admin.end();
      await maintenance.end();
      await container.stop();
    },
  };
}

/**
 * Führt `work` als Anwendungsrolle in einer Transaktion des Mandanten aus, mit rohem SQL. So prüfen Tests,
 * was die Datenbank selbst verhindert, unabhängig von Repositories.
 */
export async function asTenant<T>(
  database: TestDatabase,
  tenantId: string,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.app.pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error: unknown) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** Fügt eine Zeile ein und liefert ihre ID. */
export async function insertId(
  client: pg.ClientBase | pg.Pool,
  statement: string,
  values: ReadonlyArray<unknown>,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(`${statement} returning id`, [...values]);
  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error(`Keine ID aus: ${statement}`);
  }
  return id;
}

export type StructureIds = {
  readonly buildingGroupId: string;
  readonly cabinetId: string;
  readonly plantId: string;
  readonly controllerId: string;
  readonly catalogVersionId: string;
};

/** Gebäudegruppe 228, Schaltschrank 1111, Anlage 3614, Controller A, Katalogversion 1 (Referenzprojekt). */
export async function seedStructure(
  client: pg.ClientBase | pg.Pool,
  tenantId: string,
  options: { readonly groupNumber?: number; readonly instance?: number } = {},
): Promise<StructureIds> {
  const groupNumber = options.groupNumber ?? 228;
  const buildingGroupId = await insertId(
    client,
    "insert into building_group (tenant_id, number, name) values ($1, $2, 'Busgate Süd')",
    [tenantId, groupNumber],
  );
  const cabinetId = await insertId(
    client,
    "insert into control_cabinet (tenant_id, building_group_id, first_plant, name) values ($1, $2, 1111, 'Klimazentrale')",
    [tenantId, buildingGroupId],
  );
  const plantId = await insertId(
    client,
    "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 3614, 'Heizgruppe')",
    [tenantId, buildingGroupId, cabinetId],
  );
  const controllerId = await insertId(
    client,
    "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'A', $3)",
    [tenantId, cabinetId, options.instance ?? 1_500_000 + groupNumber],
  );
  await client.query(
    "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
    [tenantId, controllerId, plantId, cabinetId],
  );
  const catalogVersionId = await insertId(
    client,
    "insert into catalog_version (tenant_id, number, label) values ($1, $2, 'Master V2.2.3')",
    [tenantId, groupNumber],
  );
  await client.query(
    `insert into object_data_template (tenant_id, catalog_version_id, pattern, title, template_version, objects)
     values ($1, $2, 'AaaPueNN', 'Pumpe', 1, '[]')`,
    [tenantId, catalogVersionId],
  );
  return { buildingGroupId, cabinetId, plantId, controllerId, catalogVersionId };
}

export async function seedFieldDevice(
  client: pg.ClientBase | pg.Pool,
  tenantId: string,
  ids: StructureIds,
  position = 1,
): Promise<string> {
  return insertId(
    client,
    `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position,
       catalog_version_id, template_pattern, template_version)
     values ($1, $2, $3, 'Vrl', 'Pue', $4, $5, 'AaaPueNN', 1)`,
    [tenantId, ids.controllerId, ids.plantId, position, ids.catalogVersionId],
  );
}
