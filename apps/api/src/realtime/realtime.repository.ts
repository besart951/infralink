import type { PresenceEntry } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, eq, gt, inArray, isNotNull, lte, max, sql } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import {
  authUsers,
  controlCabinets,
  domainEvents,
  fieldDevices,
  presence,
  projectControlCabinets,
  projectMembers,
  spsControllers,
} from "../db/schema/index.ts";

export type ViewerScope = {
  readonly projectIds: ReadonlySet<string>;
  readonly cabinetIds: ReadonlySet<string>;
  readonly buildingGroupIds: ReadonlySet<string>;
};

const PRESENCE_TTL = sql.raw(`interval '2 minutes'`);

/** Lesezugriffe der Echtzeit: Sichtbereich eines Kontos, neueste Ereignisnummer, Präsenz (ADR 0004). */
@Injectable()
export class RealtimeRepository {
  /** Projekte, Schaltschränke und Gebäudegruppen, die ein Konto über Projektzuweisungen sieht (FA-302). */
  async viewerScope(tx: TenantTx, userId: string): Promise<ViewerScope> {
    const projects = await tx
      .select({ id: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, userId));
    const projectIds = projects.map((row) => row.id);
    const cabinets =
      projectIds.length === 0
        ? []
        : await tx
            .select({
              id: projectControlCabinets.controlCabinetId,
              groupId: controlCabinets.buildingGroupId,
            })
            .from(projectControlCabinets)
            .innerJoin(
              controlCabinets,
              eq(controlCabinets.id, projectControlCabinets.controlCabinetId),
            )
            .where(inArray(projectControlCabinets.projectId, projectIds));
    return {
      projectIds: new Set(projectIds),
      cabinetIds: new Set(cabinets.map((row) => row.id)),
      buildingGroupIds: new Set(cabinets.map((row) => row.groupId)),
    };
  }

  /** Neueste Nummer, ab der ein neuer Client ohne Lücke mitliest. */
  async latestSeq(tx: TenantTx): Promise<number> {
    const [row] = await tx
      .select({ seq: max(domainEvents.seq) })
      .from(domainEvents)
      .where(sql`${domainEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`);
    return row?.seq ?? 0;
  }

  /** Schaltschrank eines Controllers bzw. Feldgeräts, um Sperre und Präsenz gegen den Sichtbereich zu prüfen. */
  async cabinetOfController(tx: TenantTx, controllerId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ id: spsControllers.controlCabinetId })
      .from(spsControllers)
      .where(eq(spsControllers.id, controllerId));
    return row?.id;
  }

  async controllerOfDevice(tx: TenantTx, fieldDeviceId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ id: fieldDevices.controllerId })
      .from(fieldDevices)
      .where(eq(fieldDevices.id, fieldDeviceId));
    return row?.id;
  }

  async setPresence(
    tx: TenantTx,
    entry: {
      readonly tenantId: string;
      readonly connectionId: string;
      readonly userId: string;
      readonly controllerId: string | null;
      readonly fieldDeviceId: string | null;
    },
  ): Promise<string | null> {
    const [before] = await tx
      .select({ controllerId: presence.controllerId })
      .from(presence)
      .where(eq(presence.connectionId, entry.connectionId));
    await tx
      .insert(presence)
      .values({ ...entry, seenAt: sql`now()` })
      .onConflictDoUpdate({
        target: presence.connectionId,
        set: {
          controllerId: entry.controllerId,
          fieldDeviceId: entry.fieldDeviceId,
          seenAt: sql`now()`,
        },
      });
    return before?.controllerId ?? null;
  }

  /** Lebenszeichen einer Verbindung, damit ihre Präsenz nicht als veraltet gilt. */
  async touchPresence(tx: TenantTx, connectionId: string): Promise<void> {
    await tx
      .update(presence)
      .set({ seenAt: sql`now()` })
      .where(eq(presence.connectionId, connectionId));
  }

  async removePresence(tx: TenantTx, connectionId: string): Promise<string | null> {
    const [row] = await tx
      .delete(presence)
      .where(eq(presence.connectionId, connectionId))
      .returning({ controllerId: presence.controllerId });
    return row?.controllerId ?? null;
  }

  /** Veraltete Präsenz (abgestürzte Instanz) entfernen; liefert betroffene Controller. */
  async expirePresence(tx: TenantTx): Promise<ReadonlyArray<string>> {
    const rows = await tx
      .delete(presence)
      .where(lte(presence.seenAt, sql`now() - ${PRESENCE_TTL}`))
      .returning({ controllerId: presence.controllerId });
    return [
      ...new Set(rows.flatMap((row) => (row.controllerId === null ? [] : [row.controllerId]))),
    ];
  }

  async presenceAt(tx: TenantTx, controllerId: string): Promise<ReadonlyArray<PresenceEntry>> {
    const rows = await tx
      .selectDistinctOn([presence.userId, presence.fieldDeviceId], {
        userId: presence.userId,
        name: authUsers.name,
        controllerId: presence.controllerId,
        fieldDeviceId: presence.fieldDeviceId,
      })
      .from(presence)
      .innerJoin(authUsers, eq(authUsers.id, presence.userId))
      .where(
        and(
          eq(presence.controllerId, controllerId),
          isNotNull(presence.controllerId),
          gt(presence.seenAt, sql`now() - ${PRESENCE_TTL}`),
        ),
      );
    return rows.flatMap((row) =>
      row.controllerId === null
        ? []
        : [
            {
              userId: row.userId,
              name: row.name,
              controllerId: row.controllerId,
              fieldDeviceId: row.fieldDeviceId,
            },
          ],
    );
  }
}
