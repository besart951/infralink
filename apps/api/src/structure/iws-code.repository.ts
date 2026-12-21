import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import { iwsCodes } from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

export type IwsCodeRow = typeof iwsCodes.$inferSelect;

/** IWS-Codes A–Z + 001–999, z. B. B15 = B015 im Namen (FA-201). */
export class IwsCodeRepository {
  async list(tx: TenantTx): Promise<ReadonlyArray<IwsCodeRow>> {
    return tx.select().from(iwsCodes).orderBy(asc(iwsCodes.letter), asc(iwsCodes.number));
  }

  async find(tx: TenantTx, id: string): Promise<IwsCodeRow | undefined> {
    const [row] = await tx.select().from(iwsCodes).where(eq(iwsCodes.id, id));
    return row;
  }

  /** FA-204: Bei Zuordnung erst den Zielcode, dann den Schrank und die SPS sperren. */
  async forAssignment(tx: TenantTx, tenantId: string, id: string): Promise<IwsCodeRow | undefined> {
    const [row] = await tx
      .select()
      .from(iwsCodes)
      .where(and(eq(iwsCodes.tenantId, tenantId), eq(iwsCodes.id, id)))
      .for("share");
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: { readonly letter: string; readonly number: number },
  ): Promise<Result<IwsCodeRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(iwsCodes)
        .values({ tenantId: actor.tenantId, ...values })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [row] = inserted.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "iws_code",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: { letter: row.letter, number: row.number },
    });
    return ok(row);
  }

  async change(
    tx: TenantTx,
    actor: Actor,
    before: IwsCodeRow,
    expectedVersion: number,
    values: { readonly letter: string; readonly number: number },
  ): Promise<Result<IwsCodeRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(iwsCodes)
        .set({ ...values, version: sql`${iwsCodes.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(
            eq(iwsCodes.tenantId, actor.tenantId),
            eq(iwsCodes.id, before.id),
            eq(iwsCodes.version, expectedVersion),
          ),
        )
        .returning(),
    );
    if (!updated.ok) {
      return updated;
    }
    const [row] = updated.value;
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "iws_code",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { letter: before.letter, number: before.number },
      newValues: { letter: row.letter, number: row.number },
    });
    return ok(row);
  }
}
