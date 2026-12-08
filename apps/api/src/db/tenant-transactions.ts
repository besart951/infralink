import { sql } from "drizzle-orm";
import type { Database, TenantTx } from "./database.ts";

/**
 * Führt Arbeit in einer Transaktion aus, die zuerst die Mandanten-ID für Row Level Security setzt
 * (ADR 0002). `set_config(…, true)` gilt nur bis zum Ende der Transaktion, auch bei gepoolten Verbindungen.
 */
export function inTenantTransaction<T>(
  db: Database,
  tenantId: string,
  work: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return work(tx);
  });
}
