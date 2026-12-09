import type { SQL } from "drizzle-orm";
import { sql } from "drizzle-orm";

/**
 * Letzte Änderung für die Spalten AU/AV im B5-Export (FA-106): Zeitpunkt und Kürzel des Kontos, sonst der Teil
 * der E-Mail vor dem @. Wird im selben UPDATE gesetzt wie die Änderung selbst.
 */
export type ChangeStamp = { readonly changedAt: SQL; readonly changedByCode: SQL };

export function changeStamp(actorId: string | undefined): ChangeStamp {
  return {
    changedAt: sql`now()`,
    changedByCode:
      actorId === undefined
        ? sql`null`
        : sql`(select left(coalesce(nullif(code, ''), split_part(email, '@', 1)), 32) from auth_user where id = ${actorId}::uuid)`,
  };
}
