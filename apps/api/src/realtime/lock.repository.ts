import type { LockHolder } from "@infralink/domain";
import { LOCK_TTL_MS } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, eq, gt, inArray, lte, ne, sql } from "drizzle-orm";
import { memberName } from "./member-name.ts";
import type { TenantTx } from "../db/database.ts";
import { fieldDeviceLocks, tenantMembers } from "../db/schema/index.ts";

export type LockKey = {
  readonly tenantId: string;
  readonly userId: string;
  readonly connectionId: string;
  readonly fieldDeviceId: string;
};

export type AcquireResult =
  | { readonly ok: true; readonly holder: LockHolder; readonly changed: boolean }
  | { readonly ok: false; readonly holder: LockHolder | null };

const TTL = sql.raw(`interval '${LOCK_TTL_MS / 1000} seconds'`);

/**
 * Sperre pro Feldgerät (FA-706, ADR 0001 Abschnitt 5). Setzen ist atomar: eine Zeile pro Gerät, übernommen wird
 * sie nur, wenn sie abgelaufen ist oder schon demselben Konto gehört. Zeiten rechnet die Datenbank, damit
 * mehrere App-Instanzen dieselbe Uhr haben.
 */
@Injectable()
export class LockRepository {
  async acquire(tx: TenantTx, key: LockKey): Promise<AcquireResult> {
    const [before] = await tx
      .select({ userId: fieldDeviceLocks.userId, connectionId: fieldDeviceLocks.connectionId })
      .from(fieldDeviceLocks)
      .where(
        and(
          eq(fieldDeviceLocks.fieldDeviceId, key.fieldDeviceId),
          gt(fieldDeviceLocks.expiresAt, sql`now()`),
        ),
      );
    const [row] = await this.reserve(tx, key, [key.fieldDeviceId]);
    if (row === undefined) {
      const holders = await this.holdersOf(tx, [key.fieldDeviceId]);
      return { ok: false, holder: holders.get(key.fieldDeviceId) ?? null };
    }
    const holder = (await this.holdersOf(tx, [key.fieldDeviceId])).get(key.fieldDeviceId);
    return {
      ok: true,
      holder: holder ?? { userId: key.userId, name: "", expiresAt: row.expiresAt.toISOString() },
      // Neu oder von einem anderen Konto übernommen: andere müssen es sehen. Ein zweiter Tab desselben Kontos nicht.
      changed: before === undefined || before.userId !== key.userId,
    };
  }

  private reserve(tx: TenantTx, key: Omit<LockKey, "fieldDeviceId">, ids: ReadonlyArray<string>) {
    return tx
      .insert(fieldDeviceLocks)
      .values(
        ids.map((fieldDeviceId) => ({
          tenantId: key.tenantId,
          fieldDeviceId,
          userId: key.userId,
          connectionId: key.connectionId,
          expiresAt: sql`now() + ${TTL}`,
        })),
      )
      .onConflictDoUpdate({
        target: [fieldDeviceLocks.tenantId, fieldDeviceLocks.fieldDeviceId],
        set: {
          userId: key.userId,
          // Zweiter Tab desselben Kontos: die Verbindung des ersten behält die Sperre, damit ein Verlassen im
          // zweiten Tab sie nicht wegnimmt (Review M8).
          connectionId: sql`case when ${fieldDeviceLocks.userId} = ${key.userId} and ${fieldDeviceLocks.expiresAt} > now() then ${fieldDeviceLocks.connectionId} else ${key.connectionId} end`,
          acquiredAt: sql`now()`,
          expiresAt: sql`now() + ${TTL}`,
        },
        // Nur eine abgelaufene oder die eigene Sperre wird übernommen.
        setWhere: sql`${fieldDeviceLocks.expiresAt} <= now() or ${fieldDeviceLocks.userId} = ${key.userId}`,
      })
      .returning({ expiresAt: fieldDeviceLocks.expiresAt });
  }

  /** T-32 · Nur in einer Transaktion. Bei einer Fremdsperre den ganzen Vorgang zurückrollen.
   * Eine bestehende eigene Tab-Sperre behält ihre Verbindungs-ID. */
  async acquireBatch(
    tx: TenantTx,
    key: Omit<LockKey, "fieldDeviceId">,
    devices: ReadonlySet<string>,
  ) {
    const ordered = [...devices].sort();
    for (let i = 0; i < ordered.length; i += 500) {
      const batch = ordered.slice(i, i + 500);
      const held = await this.reserve(tx, key, batch);
      if (held.length !== batch.length) {
        return false;
      }
    }
    return true;
  }

  /** Verlängert die eigene Sperre bei Aktivität; `false`, wenn sie inzwischen weg ist. */
  async heartbeat(tx: TenantTx, key: LockKey): Promise<boolean> {
    const rows = await tx
      .update(fieldDeviceLocks)
      .set({ expiresAt: sql`now() + ${TTL}` })
      .where(
        and(
          eq(fieldDeviceLocks.fieldDeviceId, key.fieldDeviceId),
          eq(fieldDeviceLocks.userId, key.userId),
          gt(fieldDeviceLocks.expiresAt, sql`now()`),
        ),
      )
      .returning({ id: fieldDeviceLocks.fieldDeviceId });
    return rows.length > 0;
  }

  /** Gibt Sperren einer Verbindung frei, alle oder die eines Geräts; liefert die freigegebenen Geräte. */
  async release(
    tx: TenantTx,
    connectionId: string,
    fieldDeviceId: string | undefined,
  ): Promise<ReadonlyArray<string>> {
    const rows = await tx
      .delete(fieldDeviceLocks)
      .where(
        and(
          eq(fieldDeviceLocks.connectionId, connectionId),
          fieldDeviceId === undefined
            ? undefined
            : eq(fieldDeviceLocks.fieldDeviceId, fieldDeviceId),
        ),
      )
      .returning({ id: fieldDeviceLocks.fieldDeviceId, expiresAt: fieldDeviceLocks.expiresAt });
    return rows.map((row) => row.id);
  }

  /** Abgelaufene Sperren des Mandanten entfernen; liefert die Geräte, die wieder frei sind. */
  async expire(tx: TenantTx): Promise<ReadonlyArray<string>> {
    const rows = await tx
      .delete(fieldDeviceLocks)
      .where(lte(fieldDeviceLocks.expiresAt, sql`now()`))
      .returning({ id: fieldDeviceLocks.fieldDeviceId });
    return rows.map((row) => row.id);
  }

  /** Aktive Sperren der Geräte mit Namen der Person. */
  async holdersOf(
    tx: TenantTx,
    fieldDeviceIds: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, LockHolder>> {
    if (fieldDeviceIds.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select({
        fieldDeviceId: fieldDeviceLocks.fieldDeviceId,
        userId: fieldDeviceLocks.userId,
        // Ein Konto kann je Mandant einen anderen Anzeigenamen haben.
        name: memberName,
        expiresAt: fieldDeviceLocks.expiresAt,
      })
      .from(fieldDeviceLocks)
      .leftJoin(
        tenantMembers,
        and(
          eq(tenantMembers.tenantId, fieldDeviceLocks.tenantId),
          eq(tenantMembers.userId, fieldDeviceLocks.userId),
        ),
      )
      .where(
        and(
          inArray(fieldDeviceLocks.fieldDeviceId, [...fieldDeviceIds]),
          gt(fieldDeviceLocks.expiresAt, sql`now()`),
        ),
      );
    return new Map(
      rows.map((row) => [
        row.fieldDeviceId,
        { userId: row.userId, name: row.name, expiresAt: row.expiresAt.toISOString() },
      ]),
    );
  }

  /**
   * Erste aktive Sperre eines anderen Kontos auf einem der Geräte (FA-706): jeder Schreibzugriff prüft das in
   * derselben Transaktion; `FOR SHARE` hält die Sperrzeile bis zum Commit fest.
   */
  async heldByOther(
    tx: TenantTx,
    fieldDeviceIds: ReadonlyArray<string>,
    userId: string,
  ): Promise<(LockHolder & { readonly fieldDeviceId: string }) | undefined> {
    if (fieldDeviceIds.length === 0) {
      return undefined;
    }
    const [row] = await tx
      .select({
        fieldDeviceId: fieldDeviceLocks.fieldDeviceId,
        userId: fieldDeviceLocks.userId,
        expiresAt: fieldDeviceLocks.expiresAt,
      })
      .from(fieldDeviceLocks)
      .where(
        and(
          inArray(fieldDeviceLocks.fieldDeviceId, [...fieldDeviceIds]),
          ne(fieldDeviceLocks.userId, userId),
          gt(fieldDeviceLocks.expiresAt, sql`now()`),
        ),
      )
      .limit(1)
      .for("share");
    if (row === undefined) {
      return undefined;
    }
    const holder = (await this.holdersOf(tx, [row.fieldDeviceId])).get(row.fieldDeviceId);
    return {
      fieldDeviceId: row.fieldDeviceId,
      userId: row.userId,
      name: holder?.name ?? "",
      expiresAt: row.expiresAt.toISOString(),
    };
  }
}
