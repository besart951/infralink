import type { IoModule, IoNeed } from "@infralink/domain";
import { and, asc, desc, eq, gt, min, or } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import {
  bacnetObjects as objects,
  hardwarePlans as plans,
  hardwareReductions as reductions,
  tenantMembers,
} from "../db/schema/index.ts";
import { cabinetVisibility } from "../db/visibility.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";

export class HardwareRepository {
  async needs(
    tx: TenantTx,
    tenantId: string,
    controllerId: string,
  ): Promise<ReadonlyArray<IoNeed>> {
    return tx
      .select({
        id: objects.id,
        name: objects.objectName,
        description: objects.description,
        counts: {
          DO: objects.hwDo,
          AO: objects.hwAo,
          DI: objects.hwDi,
          AI: objects.hwAi,
        },
      })
      .from(objects)
      .where(
        and(
          eq(objects.tenantId, tenantId),
          eq(objects.controllerId, controllerId),
          or(gt(objects.hwDo, 0), gt(objects.hwAo, 0), gt(objects.hwDi, 0), gt(objects.hwAi, 0)),
        ),
      )
      .orderBy(asc(objects.objectName), asc(objects.id));
  }
  async read(tx: TenantTx, tenantId: string, controllerId: string, version?: number) {
    const [row] = await tx
      .select()
      .from(plans)
      .where(
        and(
          eq(plans.tenantId, tenantId),
          eq(plans.controllerId, controllerId),
          version === undefined ? undefined : eq(plans.version, version),
        ),
      )
      .orderBy(desc(plans.version))
      .limit(1);
    return row;
  }
  history(tx: TenantTx, tenantId: string, controllerId: string) {
    return tx
      .select({ version: plans.version, at: plans.createdAt, by: tenantMembers.displayName })
      .from(plans)
      .leftJoin(
        tenantMembers,
        and(eq(plans.tenantId, tenantMembers.tenantId), eq(plans.createdBy, tenantMembers.userId)),
      )
      .where(and(eq(plans.tenantId, tenantId), eq(plans.controllerId, controllerId)))
      .orderBy(desc(plans.version));
  }
  reductions(tx: TenantTx, tenantId: string, controllerId: string, version: number) {
    return tx
      .select({
        id: reductions.objectId,
        DO: min(reductions.doCount),
        AO: min(reductions.aoCount),
        DI: min(reductions.diCount),
        AI: min(reductions.aiCount),
      })
      .from(reductions)
      .where(
        and(
          eq(reductions.tenantId, tenantId),
          eq(reductions.controllerId, controllerId),
          eq(reductions.version, version),
        ),
      )
      .groupBy(reductions.objectId);
  }
  async append(
    tx: TenantTx,
    context: TenantContext,
    cabinetId: string,
    record: {
      controllerId: string;
      version: number;
      modules: ReadonlyArray<IoModule>;
      needs: ReadonlyArray<IoNeed>;
    },
  ) {
    const { tenantId, userId } = context;
    const [row] = await tx
      .insert(plans)
      .values({ ...record, tenantId, createdBy: userId })
      .onConflictDoNothing()
      .returning({ id: plans.id });
    if (!row) {
      return false;
    }
    await recordChange(tx, {
      tenantId,
      actorId: userId,
      visibility: cabinetVisibility(cabinetId),
      operation: "create",
      entity: "hardware_plan",
      entityId: row.id,
      version: record.version,
      oldValues: undefined,
      newValues: {
        controllerId: record.controllerId,
        version: record.version,
        modules: record.modules.map((unit) => unit.id),
        channels: record.modules.reduce((sum, unit) => sum + unit.channels.length, 0),
      },
    });
    return true;
  }
}
