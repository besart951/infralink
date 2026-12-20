import type { Database, DatabaseConnection } from "./database.ts";

/** Datenbankverbindung als Injektions-Token. Repositories erhalten Transaktionen, nie diese Klasse. */
export class DatabaseClient {
  constructor(private readonly connection: DatabaseConnection) {}

  get db(): Database {
    return this.connection.db;
  }

  /** Prüft die Verbindung und Leserechte der App am migrierten Schema, ohne Mandantendaten zu lesen. */
  async ready(): Promise<boolean> {
    try {
      const probe = { text: "select 1 from public.tenant limit 0", query_timeout: 2000 };
      await this.connection.pool.query(probe);
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.connection.pool.end();
  }
}
