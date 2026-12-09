import type { Result } from "@infralink/domain";
import { err } from "@infralink/domain";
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

/**
 * Lesende Transaktion mit festem Stand (`REPEATABLE READ, READ ONLY`), z. B. für Exporte: alle Abfragen sehen
 * denselben Zeitpunkt, auch wenn andere währenddessen schreiben (ADR 0005).
 */
export function inTenantSnapshot<T>(
  db: Database,
  tenantId: string,
  work: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  return db.transaction(
    async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
      return work(tx);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Interne Markierung: ein erwartbarer Fehler soll die Transaktion zurückrollen. */
const ROLLBACK = new Error("Transaktion wegen eines erwartbaren Fehlers zurückgerollt");

/**
 * Wie `inTenantTransaction`, aber für Arbeit, die ein `Result` liefert: Ein Fehlerresultat rollt die ganze
 * Transaktion zurück, damit kein halber Schreibvorgang samt Audit und Outbox bestehen bleibt (AGENTS.md).
 */
export async function inTenantResult<T, E>(
  db: Database,
  tenantId: string,
  work: (tx: TenantTx) => Promise<Result<T, E>>,
): Promise<Result<T, E>> {
  let failure: { readonly error: E } | undefined;
  try {
    return await inTenantTransaction(db, tenantId, async (tx) => {
      const result = await work(tx);
      if (!result.ok) {
        failure = { error: result.error };
        throw ROLLBACK;
      }
      return result;
    });
  } catch (error: unknown) {
    if (failure !== undefined && Object.is(error, ROLLBACK)) {
      return err(failure.error);
    }
    throw error;
  }
}
