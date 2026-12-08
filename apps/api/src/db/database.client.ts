import type { Database, DatabaseConnection } from "./database.ts";

/** Datenbankverbindung als Injektions-Token. Repositories erhalten Transaktionen, nie diese Klasse. */
export class DatabaseClient {
  constructor(private readonly connection: DatabaseConnection) {}

  get db(): Database {
    return this.connection.db;
  }

  async close(): Promise<void> {
    await this.connection.pool.end();
  }
}
