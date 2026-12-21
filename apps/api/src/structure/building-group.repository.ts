import { buildingGroupVisibility } from "../db/visibility.ts";
import type { Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import { uniqueConstraint } from "../db/postgres-errors.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import { buildingGroupIwsCodes, buildingGroups, iwsCodes } from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

export type BuildingGroupRow = typeof buildingGroups.$inferSelect;

export type RepositoryError =
  | { readonly code: "NOT_FOUND"; readonly id: string }
  | { readonly code: "VERSION_CONFLICT"; readonly id: string; readonly expected: number }
  | { readonly code: "DUPLICATE"; readonly constraint: string };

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
    values: { readonly number: number; readonly name: string; readonly sector?: string | null },
  ): Promise<Result<BuildingGroupRow, RepositoryError>> {
    try {
      // Savepoint: ein Unique-Fehler bricht nur diesen Schritt ab, frühere Schreibvorgänge der Transaktion bleiben.
      const [row] = await tx.transaction((savepoint) =>
        savepoint
          .insert(buildingGroups)
          .values({
            tenantId: actor.tenantId,
            number: values.number,
            name: values.name,
            sector: values.sector ?? null,
          })
          .returning(),
      );
      if (row === undefined) {
        return err({ code: "DUPLICATE", constraint: "building_group_number_uq" });
      }
      await recordChange(tx, {
        visibility: buildingGroupVisibility(row.id),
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
      visibility: buildingGroupVisibility(id),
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

export type BuildingGroupWithIws = BuildingGroupRow & {
  readonly iwsCodes: ReadonlyArray<{
    readonly id: string;
    readonly letter: string;
    readonly number: number;
  }>;
};

/** Gebäudegruppen mit ihren IWS-Codes (n:m, FA-201). */
export class BuildingGroupIwsRepository {
  async listWithIws(tx: TenantTx): Promise<ReadonlyArray<BuildingGroupWithIws>> {
    const groups = await tx.select().from(buildingGroups).orderBy(asc(buildingGroups.number));
    const links = await tx
      .select({
        buildingGroupId: buildingGroupIwsCodes.buildingGroupId,
        id: iwsCodes.id,
        letter: iwsCodes.letter,
        number: iwsCodes.number,
      })
      .from(buildingGroupIwsCodes)
      .innerJoin(iwsCodes, eq(iwsCodes.id, buildingGroupIwsCodes.iwsCodeId))
      .orderBy(asc(iwsCodes.letter), asc(iwsCodes.number));
    return groups.map((group) => ({
      ...group,
      iwsCodes: links
        .filter((link) => link.buildingGroupId === group.id)
        .map(({ id, letter, number }) => ({ id, letter, number })),
    }));
  }

  async find(tx: TenantTx, id: string): Promise<BuildingGroupRow | undefined> {
    const [row] = await tx.select().from(buildingGroups).where(eq(buildingGroups.id, id));
    return row;
  }

  async update(
    tx: TenantTx,
    actor: Actor,
    id: string,
    expectedVersion: number,
    values: { readonly name: string; readonly sector: string | null },
  ): Promise<Result<BuildingGroupRow, WriteError>> {
    const before = await this.find(tx, id);
    if (before === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    if (before.name === values.name && before.sector === values.sector) {
      return ok(before);
    }
    const [row] = await tx
      .update(buildingGroups)
      .set({ ...values, version: sql`${buildingGroups.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(buildingGroups.id, id), eq(buildingGroups.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: buildingGroupVisibility(id),
      ...actor,
      entity: "building_group",
      entityId: id,
      operation: "update",
      version: row.version,
      oldValues: { name: before.name, sector: before.sector },
      newValues: { name: row.name, sector: row.sector },
    });
    return ok(row);
  }

  /** Setzt die IWS-Codes einer Gebäudegruppe; ein Code, den ein Schaltschrank noch nutzt, bleibt (FK). */
  async setIwsCodes(
    tx: TenantTx,
    actor: Actor,
    group: BuildingGroupRow,
    iwsCodeIds: ReadonlyArray<string>,
    mode: "advance-version" | "reuse-version" = "advance-version",
  ): Promise<Result<BuildingGroupRow, WriteError>> {
    // Auch eine reine Zuordnung gehört zur Version des Aggregats (FA-201, FA-708).
    const expected = and(
      eq(buildingGroups.tenantId, actor.tenantId),
      eq(buildingGroups.id, group.id),
      eq(buildingGroups.version, group.version),
    );
    const [locked] = await tx.select().from(buildingGroups).where(expected).for("update");
    if (!locked) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const current = await tx
      .select({ id: buildingGroupIwsCodes.iwsCodeId })
      .from(buildingGroupIwsCodes)
      .where(
        and(
          eq(buildingGroupIwsCodes.tenantId, actor.tenantId),
          eq(buildingGroupIwsCodes.buildingGroupId, group.id),
        ),
      );
    const before = new Set(current.map((row) => row.id));
    const after = new Set(iwsCodeIds);
    const added = [...after].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !after.has(id));
    if (added.length === 0 && removed.length === 0) {
      return ok(locked);
    }
    const written = await guarded(tx, async (savepoint) => {
      if (removed.length > 0) {
        await savepoint
          .delete(buildingGroupIwsCodes)
          .where(
            and(
              eq(buildingGroupIwsCodes.tenantId, actor.tenantId),
              eq(buildingGroupIwsCodes.buildingGroupId, group.id),
              inArray(buildingGroupIwsCodes.iwsCodeId, removed),
            ),
          );
      }
      if (added.length > 0) {
        await savepoint.insert(buildingGroupIwsCodes).values(
          added.map((iwsCodeId) => ({
            tenantId: actor.tenantId,
            buildingGroupId: group.id,
            iwsCodeId,
          })),
        );
      }
    });
    if (!written.ok) {
      return written;
    }
    const [updated] =
      mode === "advance-version"
        ? await tx
            .update(buildingGroups)
            .set({ version: group.version + 1, updatedAt: sql`now()` })
            .where(expected)
            .returning()
        : [locked];
    if (!updated) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: buildingGroupVisibility(group.id),
      ...actor,
      entity: "building_group",
      entityId: group.id,
      operation: "update",
      version: updated.version,
      oldValues: { iwsCodes: [...before].sort() },
      newValues: { iwsCodes: [...after].sort() },
    });
    return ok(updated);
  }
}
