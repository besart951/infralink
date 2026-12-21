import { cabinetVisibility } from "../db/visibility.ts";
import type { NumberStatus, Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import {
  b5References,
  spsControllers,
  controlCabinets,
  buildingGroups,
  iwsCodes,
  mstpDevices,
} from "../db/schema/index.ts";
import type { Actor } from "./actor.ts";

export type CabinetRow = typeof controlCabinets.$inferSelect;

export type CabinetValues = {
  readonly name: string;
  readonly roomNumber: string | null;
  readonly iwsCodeId: string | null;
  readonly remark: string | null;
};

function audit(row: CabinetRow): AuditValues {
  return {
    firstPlant: row.firstPlant,
    suffix: row.suffix,
    name: row.name,
    roomNumber: row.roomNumber,
    iwsCodeId: row.iwsCodeId,
    numberStatus: row.numberStatus,
    remark: row.remark,
  };
}

/** Schaltschränke einer Gebäudegruppe, z. B. 228 1111 00 (Pflichtenheft 3.3, FA-203, FA-204). */
export class CabinetRepository {
  async hasB5Reference(tx: TenantTx, cabinetId: string, tenantId: string): Promise<boolean> {
    const [ref] = await tx
      .select({ id: b5References.id })
      .from(b5References)
      .innerJoin(spsControllers, eq(spsControllers.id, b5References.controllerId))
      .where(
        and(
          eq(spsControllers.controlCabinetId, cabinetId),
          eq(spsControllers.tenantId, tenantId),
          eq(b5References.tenantId, tenantId),
        ),
      )
      .limit(1);
    return ref !== undefined;
  }
  /** Flache Suchprojektion ohne Feldgeräte und Zähler. Auch Schränke ohne SPS bleiben auffindbar. */
  async explorerRows(
    tx: TenantTx,
    tenantId: string,
    cabinetIds: ReadonlyArray<string> | undefined,
  ) {
    if (cabinetIds?.length === 0) {
      return [];
    }
    const c = controlCabinets;
    const s = spsControllers;
    return tx
      .select({
        cabinetId: c.id,
        cabinetName: c.name,
        firstPlant: c.firstPlant,
        suffix: c.suffix,
        buildingGroup: buildingGroups.number,
        groupName: buildingGroups.name,
        iws: { letter: iwsCodes.letter, number: iwsCodes.number },
        controller: {
          id: s.id,
          letter: s.letter,
          description: s.description,
          ipAddress: s.ipAddress,
        },
        bus: {
          letter: mstpDevices.letter,
          deviceTypeLetter: mstpDevices.deviceTypeLetter,
          name: mstpDevices.name,
        },
      })
      .from(c)
      .innerJoin(buildingGroups, eq(buildingGroups.id, c.buildingGroupId))
      .leftJoin(iwsCodes, eq(iwsCodes.id, c.iwsCodeId))
      .leftJoin(s, eq(s.controlCabinetId, c.id))
      .leftJoin(mstpDevices, eq(mstpDevices.controllerId, s.id))
      .where(
        and(
          eq(c.tenantId, tenantId),
          cabinetIds === undefined ? undefined : inArray(c.id, [...cabinetIds]),
        ),
      )
      .orderBy(
        asc(buildingGroups.number),
        asc(c.firstPlant),
        asc(c.suffix),
        asc(s.letter),
        asc(mstpDevices.letter),
      );
  }

  async listByGroup(tx: TenantTx, buildingGroupId: string): Promise<ReadonlyArray<CabinetRow>> {
    return tx
      .select()
      .from(controlCabinets)
      .where(eq(controlCabinets.buildingGroupId, buildingGroupId))
      .orderBy(asc(controlCabinets.firstPlant), asc(controlCabinets.suffix));
  }

  /** Bei einer mandantenweiten Korrektur bleibt die Zuordnung bis zur Umbenennung stabil. */
  async idsForIws(
    tx: TenantTx,
    tenantId: string,
    id: string,
    mode: "read" | "update",
  ): Promise<ReadonlyArray<string>> {
    const query = tx
      .select({ id: controlCabinets.id })
      .from(controlCabinets)
      .where(and(eq(controlCabinets.tenantId, tenantId), eq(controlCabinets.iwsCodeId, id)))
      .orderBy(asc(controlCabinets.id));
    const rows = await (mode === "update" ? query.for("update") : query);
    return rows.map((row) => row.id);
  }

  async listAll(tx: TenantTx): Promise<ReadonlyArray<CabinetRow>> {
    return tx.select().from(controlCabinets);
  }

  async find(
    tx: TenantTx,
    id: string,
    tenantId: string,
    mode: "read" | "update" = "read",
  ): Promise<CabinetRow | undefined> {
    const query = tx
      .select()
      .from(controlCabinets)
      .where(and(eq(controlCabinets.tenantId, tenantId), eq(controlCabinets.id, id)));
    const [row] = await (mode === "update" ? query.for("update") : query);
    return row;
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: CabinetValues & {
      readonly buildingGroupId: string;
      readonly firstPlant: number;
      readonly suffix: number;
      readonly numberStatus: NumberStatus;
      readonly importIssue?: string | null;
    },
  ): Promise<Result<CabinetRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(controlCabinets)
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
      visibility: cabinetVisibility(row.id),
      ...actor,
      entity: "control_cabinet",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: audit(row),
    });
    return ok(row);
  }

  /** Ändert Felder mit Versionsprüfung; unveränderte Werte schreiben nichts. */
  async update(
    tx: TenantTx,
    actor: Actor,
    before: CabinetRow,
    expectedVersion: number,
    values: Partial<CabinetValues> & {
      readonly firstPlant?: number;
      readonly suffix?: number;
      readonly numberStatus?: NumberStatus;
      readonly importIssue?: string | null;
    },
  ): Promise<Result<CabinetRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(controlCabinets)
        .set({ ...values, version: sql`${controlCabinets.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(
            eq(controlCabinets.tenantId, actor.tenantId),
            eq(controlCabinets.id, before.id),
            eq(controlCabinets.version, expectedVersion),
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
      visibility: cabinetVisibility(row.id),
      ...actor,
      entity: "control_cabinet",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: audit(before),
      newValues: audit(row),
    });
    return ok(row);
  }
}
