import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import type { TenantTx } from "./database.ts";
import { postgresFailure } from "./postgres-errors.ts";

/** Erwartbare Fehler eines Schreibvorgangs; Services übersetzen sie in Fachfehler, Controller in HTTP. */
export type WriteError =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE"; readonly constraint: string }
  | { readonly code: "INVALID_REFERENCE"; readonly constraint: string }
  | { readonly code: "CHECK_FAILED"; readonly constraint: string }
  | { readonly code: "FA-304"; readonly project: string };

/**
 * Führt einen Schreibschritt in einem Savepoint aus: ein Verstoss gegen Unique-, Fremdschlüssel- oder Check-Regeln
 * bricht nur diesen Schritt ab und wird zum `WriteError`; frühere Schreibvorgänge der Transaktion bleiben.
 */
export async function guarded<T>(
  tx: TenantTx,
  work: (savepoint: TenantTx) => Promise<T>,
): Promise<Result<T, WriteError>> {
  try {
    return ok(await tx.transaction(work));
  } catch (error: unknown) {
    const failure = postgresFailure(error);
    switch (failure?.code) {
      case "23505":
        return err({ code: "DUPLICATE", constraint: failure.constraint ?? "unique" });
      case "23503":
        return err({ code: "INVALID_REFERENCE", constraint: failure.constraint ?? "foreign key" });
      case "23514":
        return err({ code: "CHECK_FAILED", constraint: failure.constraint ?? "check" });
      case "23P04":
        return err({ code: "FA-304", project: failure.detail ?? "" });
      default:
        throw error;
    }
  }
}
