import { cabinetVisibility, visibilityOfPlant } from "../db/visibility.ts";
import type { NumberStatus, Result, RoomKind } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { plants, rooms } from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

export type PlantRow = typeof plants.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;

export type PlantValues = {
  readonly name: string;
  readonly roomNumber: string | null;
  readonly remark: string | null;
};

function audit(row: PlantRow): AuditValues {
  return {
    code: row.code,
    name: row.name,
    roomNumber: row.roomNumber,
    numberStatus: row.numberStatus,
    remark: row.remark,
  };
}

/** Anlagen eines Schaltschranks, z. B. 228 2111 (PR-08, FA-203, FA-204). */
export class PlantRepository {
  async listByCabinet(tx: TenantTx, controlCabinetId: string): Promise<ReadonlyArray<PlantRow>> {
    return tx
      .select()
      .from(plants)
      .where(eq(plants.controlCabinetId, controlCabinetId))
      .orderBy(asc(plants.code));
  }

  /** FA-204, FA-208: Nach der Schranksperre gehören noch dieselben IDs zu den geplanten Anlagenummern. */
  async assignmentsForImport(
    tx: TenantTx,
    tenantId: string,
    controlCabinetId: string,
    codes: ReadonlyArray<number>,
  ): Promise<ReadonlyMap<number, string>> {
    if (!codes.length) {
      return new Map();
    }
    const rows = await tx
      .select({ id: plants.id, code: plants.code })
      .from(plants)
      .where(
        and(
          eq(plants.tenantId, tenantId),
          eq(plants.controlCabinetId, controlCabinetId),
          inArray(plants.code, [...codes]),
        ),
      )
      .orderBy(asc(plants.id))
      .for("share");
    return new Map(rows.map((row) => [row.code, row.id]));
  }

  async codesInGroup(tx: TenantTx, buildingGroupId: string): Promise<ReadonlyArray<number>> {
    const rows = await tx
      .select({ code: plants.code })
      .from(plants)
      .where(eq(plants.buildingGroupId, buildingGroupId));
    return rows.map((row) => row.code);
  }

  /**
   * Codes der Gebäudegruppe zum Vergeben einer neuen Nummer (FA-203). Sperrt die Nummernvergabe der Gruppe bis zum
   * Ende der Transaktion, damit zwei gleichzeitige Anlagen nicht dieselbe nächste Nummer erhalten.
   */
  async codesForNumbering(tx: TenantTx, buildingGroupId: string): Promise<ReadonlyArray<number>> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`plant-numbering:${buildingGroupId}`}))`,
    );
    return this.codesInGroup(tx, buildingGroupId);
  }

  async find(tx: TenantTx, id: string): Promise<PlantRow | undefined> {
    const [row] = await tx.select().from(plants).where(eq(plants.id, id));
    return row;
  }

  async findByCode(
    tx: TenantTx,
    buildingGroupId: string,
    code: number,
  ): Promise<PlantRow | undefined> {
    const [row] = await tx
      .select()
      .from(plants)
      .where(and(eq(plants.buildingGroupId, buildingGroupId), eq(plants.code, code)));
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: PlantValues & {
      readonly buildingGroupId: string;
      readonly controlCabinetId: string;
      readonly code: number;
      readonly numberStatus: NumberStatus;
      readonly importIssue?: string | null;
    },
  ): Promise<Result<PlantRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(plants)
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
      visibility: cabinetVisibility(row.controlCabinetId),
      ...actor,
      entity: "plant",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: audit(row),
    });
    return ok(row);
  }

  async update(
    tx: TenantTx,
    actor: Actor,
    before: PlantRow,
    expectedVersion: number,
    values: Partial<PlantValues> & {
      readonly code?: number;
      readonly numberStatus?: NumberStatus;
      readonly importIssue?: string | null;
    },
  ): Promise<Result<PlantRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(plants)
        .set({ ...values, version: sql`${plants.version} + 1`, updatedAt: sql`now()` })
        .where(and(eq(plants.id, before.id), eq(plants.version, expectedVersion)))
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
      visibility: cabinetVisibility(row.controlCabinetId),
      ...actor,
      entity: "plant",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: audit(before),
      newValues: audit(row),
    });
    return ok(row);
  }
}

/** Räume und Zonen pro Anlage, Rnn/Znn automatisch (FA-210). */
export class RoomRepository {
  async listByPlant(tx: TenantTx, plantId: string): Promise<ReadonlyArray<RoomRow>> {
    return tx
      .select()
      .from(rooms)
      .where(eq(rooms.plantId, plantId))
      .orderBy(asc(rooms.kind), asc(rooms.index));
  }

  async find(tx: TenantTx, id: string): Promise<RoomRow | undefined> {
    const [row] = await tx.select().from(rooms).where(eq(rooms.id, id));
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: {
      readonly plantId: string;
      readonly kind: RoomKind;
      readonly index: number;
      readonly numberConfirmed?: boolean;
      readonly roomNumber: string;
      readonly name: string;
    },
  ): Promise<Result<RoomRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(rooms)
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
      visibility: await visibilityOfPlant(tx, row.plantId),
      ...actor,
      entity: "room",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: {
        kind: row.kind,
        index: row.index,
        roomNumber: row.roomNumber,
        name: row.name,
        numberConfirmed: row.numberConfirmed,
      },
    });
    return ok(row);
  }

  async update(
    tx: TenantTx,
    actor: Actor,
    before: RoomRow,
    expectedVersion: number,
    values: { readonly roomNumber: string; readonly name: string },
  ): Promise<Result<RoomRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const [row] = await tx
      .update(rooms)
      .set({
        ...values,
        numberConfirmed: true,
        version: sql`${rooms.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(rooms.id, before.id), eq(rooms.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: await visibilityOfPlant(tx, row.plantId),
      ...actor,
      entity: "room",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: {
        roomNumber: before.roomNumber,
        name: before.name,
        numberConfirmed: before.numberConfirmed,
      },
      newValues: {
        roomNumber: row.roomNumber,
        name: row.name,
        numberConfirmed: row.numberConfirmed,
      },
    });
    return ok(row);
  }
}
