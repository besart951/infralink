import { activeProjectAccess } from "@infralink/domain";
import type { PresenceEntry } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, eq, gt, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { currentTenant } from "../db/schema/columns.ts";
import { memberName } from "./member-name.ts";
import type { TenantTx } from "../db/database.ts";
import {
  tenantMembers,
  controlCabinets,
  fieldDevices,
  presence,
  projectControlCabinets,
  projectMembers,
  projects as projectTable,
  spsControllers,
} from "../db/schema/index.ts";

export type ViewerScope = {
  readonly inspectionCabinets: ReadonlyMap<string, ReadonlySet<string>>;
  readonly costProjectIds: ReadonlySet<string>;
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
      .select({
        id: projectMembers.projectId,
        access: projectMembers.access,
        status: projectTable.status,
      })
      .from(projectMembers)
      .innerJoin(
        projectTable,
        and(
          eq(projectTable.id, projectMembers.projectId),
          eq(projectTable.tenantId, projectMembers.tenantId),
        ),
      )
      .where(and(eq(projectMembers.tenantId, currentTenant), eq(projectMembers.userId, userId)));
    const projectIds = projects.map((row) => row.id);
    const cabinets =
      projectIds.length === 0
        ? []
        : await tx
            .select({
              id: projectControlCabinets.controlCabinetId,
              projectId: projectControlCabinets.projectId,
              groupId: controlCabinets.buildingGroupId,
            })
            .from(projectControlCabinets)
            .innerJoin(
              controlCabinets,
              eq(controlCabinets.id, projectControlCabinets.controlCabinetId),
            )
            .where(inArray(projectControlCabinets.projectId, projectIds));
    const active = new Set(
      projects.filter((p) => activeProjectAccess(p.status, p.access)).map((p) => p.id),
    );
    const inspectionCabinets = new Map<string, Set<string>>();
    for (const { id, projectId } of cabinets) {
      if (!active.has(projectId)) {
        continue;
      }
      const inProject = inspectionCabinets.get(projectId) ?? new Set<string>();
      inProject.add(id);
      inspectionCabinets.set(projectId, inProject);
    }
    return {
      inspectionCabinets,
      projectIds: new Set(projectIds),
      costProjectIds: active,
      cabinetIds: new Set(cabinets.map((row) => row.id)),
      buildingGroupIds: new Set(cabinets.map((row) => row.groupId)),
    };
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
        name: memberName,
        controllerId: presence.controllerId,
        fieldDeviceId: presence.fieldDeviceId,
      })
      .from(presence)
      .innerJoin(
        tenantMembers,
        and(
          eq(tenantMembers.tenantId, presence.tenantId),
          eq(tenantMembers.userId, presence.userId),
        ),
      )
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
