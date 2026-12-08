import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { schema } from "./schema/index.ts";

export type Database = NodePgDatabase<typeof schema>;

/** Transaktion mit gesetzter Mandanten-ID; nur darüber greifen Repositories auf Daten zu. */
export type TenantTx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type DatabaseConnection = {
  readonly db: Database;
  readonly pool: pg.Pool;
};

/**
 * Verbindung der Anwendung. Die Rolle hinter `connectionString` darf nicht Eigentümerin der Tabellen sein,
 * sonst greift Row Level Security nicht (ADR 0001).
 */
export function connectDatabase(connectionString: string): DatabaseConnection {
  const pool = new pg.Pool({ connectionString, max: 10 });
  return { pool, db: drizzle(pool, { schema, casing: "snake_case" }) };
}
