import type { CompanyType, Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { uniqueConstraint } from "../db/postgres-errors.ts";
import { companies } from "../db/schema/index.ts";

export type CompanyRow = typeof companies.$inferSelect;

export type CompanyError =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE" };

type Actor = { readonly tenantId: string; readonly actorId: string };

/** Firmen eines Mandanten (FA-102). */
export class CompanyRepository {
  async list(tx: TenantTx): Promise<ReadonlyArray<CompanyRow>> {
    return tx.select().from(companies).orderBy(asc(companies.name));
  }

  async find(tx: TenantTx, id: string): Promise<CompanyRow | undefined> {
    const [row] = await tx.select().from(companies).where(eq(companies.id, id));
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: { readonly name: string; readonly type: CompanyType },
  ): Promise<Result<CompanyRow, CompanyError>> {
    try {
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .insert(companies)
          .values({ tenantId: actor.tenantId, name: values.name, type: values.type })
          .returning(),
      );
      if (row === undefined) {
        return err({ code: "DUPLICATE" });
      }
      await recordChange(tx, {
        visibility: { kind: "admins" },
        ...actor,
        entity: "company",
        entityId: row.id,
        operation: "create",
        version: row.version,
        oldValues: undefined,
        newValues: { name: row.name, type: row.type },
      });
      return ok(row);
    } catch (error: unknown) {
      if (uniqueConstraint(error) !== undefined) {
        return err({ code: "DUPLICATE" });
      }
      throw error;
    }
  }

  async rename(
    tx: TenantTx,
    actor: Actor,
    id: string,
    expectedVersion: number,
    name: string,
  ): Promise<Result<CompanyRow, CompanyError>> {
    const before = await this.find(tx, id);
    if (before === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    if (before.name === name) {
      return ok(before);
    }
    try {
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .update(companies)
          .set({ name, version: sql`${companies.version} + 1`, updatedAt: sql`now()` })
          .where(and(eq(companies.id, id), eq(companies.version, expectedVersion)))
          .returning(),
      );
      if (row === undefined) {
        return err({ code: "VERSION_CONFLICT" });
      }
      await recordChange(tx, {
        visibility: { kind: "admins" },
        ...actor,
        entity: "company",
        entityId: id,
        operation: "update",
        version: row.version,
        oldValues: { name: before.name },
        newValues: { name: row.name },
      });
      return ok(row);
    } catch (error: unknown) {
      if (uniqueConstraint(error) !== undefined) {
        return err({ code: "DUPLICATE" });
      }
      throw error;
    }
  }
}
