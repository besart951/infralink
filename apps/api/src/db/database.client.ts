import { getTableConfig } from "drizzle-orm/pg-core";
import { schema } from "./schema/index.ts";
import type { Database, DatabaseConnection } from "./database.ts";

// Der Katalog enthält nur Metadaten. Eine Anfrage genügt auch bei einem grossen Datenbestand.
const requiredTables = Object.values(schema).map((table) => {
  const { name, columns, enableRLS } = getTableConfig(table);
  return { name, fields: columns.map((column) => column.name), rls: enableRLS };
});
// Diese Tabelle wird in der SQL-Migration 0001 angelegt und hat kein Drizzle-Modell.
requiredTables.push({ name: "outbox_state", fields: ["singleton", "pruned_through"], rls: true });
const requirements = JSON.stringify(requiredTables);

/** Datenbankverbindung als Injektions-Token. Repositories erhalten Transaktionen, nie diese Klasse. */
export class DatabaseClient {
  constructor(private readonly connection: DatabaseConnection) {}

  get db(): Database {
    return this.connection.db;
  }

  /** Prüft die Verbindung und Leserechte der App am migrierten Schema, ohne Mandantendaten zu lesen. */
  async ready(): Promise<boolean> {
    try {
      const probe = {
        text: `select not exists (
          select from jsonb_to_recordset($1::jsonb) as t(name text, fields text[], rls boolean)
          left join pg_class c on c.relnamespace = 'public'::regnamespace and c.relname = t.name
          where c.oid is null or c.relkind <> 'r' or not has_table_privilege(c.oid,'SELECT')
             or (t.rls and (not row_security_active(c.oid)
               or not exists (select from pg_policy where polrelid = c.oid)))
             or not t.fields <@ array(select a.attname::text from pg_attribute a
               where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)
        ) as ready`,
        values: [requirements],
        query_timeout: 2000,
      };
      const { rows } = await this.connection.pool.query<{ ready: boolean }>(probe);
      return rows[0]?.ready === true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.connection.pool.end();
  }
}
