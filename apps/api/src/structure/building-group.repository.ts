import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { buildingGroups } from "../db/schema/index.ts";

export type BuildingGroupRow = typeof buildingGroups.$inferSelect;

export type RepositoryError =
  | { readonly code: "NOT_FOUND"; readonly id: string }
  | { readonly code: "VERSION_CONFLICT"; readonly id: string; readonly expected: number }
  | { readonly code: "DUPLICATE"; readonly constraint: string };

type Actor = { readonly tenantId: string; readonly actorId: string | undefined };

const UNIQUE_VIOLATION = "23505";

/** Drizzle verpackt Treiberfehler; der PostgreSQL-Code steckt in `cause`. */
function uniqueConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    if ("code" in current && current.code === UNIQUE_VIOLATION) {
      return "constraint" in current && typeof current.constraint === "string"
        ? current.constraint
        : "unique";
    }
    current = current.cause;
  }
  return undefined;
}

/**
 * Repository für Gebäudegruppen (FA-201). Jede Änderung prüft die Version (optimistische Sperre) und schreibt
 * Outbox und Audit-Log in derselben Transaktion.
 */
export class BuildingGroupRepository {
  async list(tx: TenantTx): Promise<ReadonlyArray<BuildingGroupRow>> {
    return tx.select().from(buildingGroups).orderBy(asc(buildingGroups.number));
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: { readonly number: number; readonly name: string },
  ): Promise<Result<BuildingGroupRow, RepositoryError>> {
    try {
      // Savepoint: ein Unique-Fehler bricht nur diesen Schritt ab, frühere Schreibvorgänge der Transaktion bleiben.
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .insert(buildingGroups)
          .values({ tenantId: actor.tenantId, number: values.number, name: values.name })
          .returning(),
      );
      if (row === undefined) {
        return err({ code: "DUPLICATE", constraint: "building_group_number_uq" });
      }
      await recordChange(tx, {
        ...actor,
        entity: "building_group",
        entityId: row.id,
        operation: "create",
        version: row.version,
        oldValues: undefined,
        newValues: { number: row.number, name: row.name },
      });
      return ok(row);
    } catch (error: unknown) {
      const constraint = uniqueConstraint(error);
      if (constraint !== undefined) {
        return err({ code: "DUPLICATE", constraint });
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
  ): Promise<Result<BuildingGroupRow, RepositoryError>> {
    const [before] = await tx.select().from(buildingGroups).where(eq(buildingGroups.id, id));
    if (before === undefined) {
      return err({ code: "NOT_FOUND", id });
    }
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT", id, expected: expectedVersion });
    }
    if (before.name === name) {
      return ok(before);
    }
    const [row] = await tx
      .update(buildingGroups)
      .set({ name, version: sql`${buildingGroups.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(buildingGroups.id, id), eq(buildingGroups.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT", id, expected: expectedVersion });
    }
    await recordChange(tx, {
      ...actor,
      entity: "building_group",
      entityId: id,
      operation: "update",
      version: row.version,
      oldValues: { name: before.name },
      newValues: { name: row.name },
    });
    return ok(row);
  }
}
