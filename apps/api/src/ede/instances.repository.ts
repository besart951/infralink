import type { InstanceAssignment, InstanceProof } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { recordChange, recordObjectAudit } from "../db/change-log.ts";
import { changeStamp } from "../db/change-stamp.ts";
import type { TenantTx } from "../db/database.ts";
import {
  bacnetObjects as objects,
  instanceImports as imports,
  tenantMembers,
} from "../db/schema/index.ts";
import { visibilityOfController } from "../db/visibility.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { InstanceSource } from "./instances.schemas.ts";

type ImportRow = typeof imports.$inferSelect;
type ObjectVersion = {
  readonly id: string;
  readonly version: number;
  readonly fieldDeviceId: string;
};

export function receipt(row: ImportRow) {
  return {
    version: row.version,
    author: row.author,
    createdAt: row.createdAt.toISOString(),
    kind: row.kind,
    revision: row.revision,
    deviceInstance: row.deviceInstance,
    checksum: row.checksum,
    count: row.assignments.length,
  };
}

@Injectable()
export class InstanceRepository {
  async book(tx: TenantTx, tenantId: string, controllerId: string) {
    const rows = await tx
      .select({
        id: objects.id,
        objectName: objects.objectName,
        instanceNumber: objects.instanceNumber,
        type: objects.type,
        version: objects.version,
        fieldDeviceId: objects.fieldDeviceId,
      })
      .from(objects)
      .where(and(eq(objects.tenantId, tenantId), eq(objects.controllerId, controllerId)))
      .orderBy(asc(objects.id));
    const history = await tx
      .select()
      .from(imports)
      .where(and(eq(imports.tenantId, tenantId), eq(imports.controllerId, controllerId)))
      .orderBy(desc(imports.version));
    const proofs = new Map<string, InstanceProof & { readonly version: number }>();
    for (const entry of history) {
      for (const assignment of entry.assignments) {
        if (!proofs.has(assignment.objectId)) {
          proofs.set(assignment.objectId, {
            deviceInstance: entry.deviceInstance,
            assignment,
            version: entry.version,
          });
        }
      }
    }
    return {
      objects: rows,
      proofs,
      history: history.map(receipt),
      version: history[0]?.version ?? 0,
    };
  }

  async find(tx: TenantTx, tenantId: string, controllerId: string, version: number) {
    const [row] = await tx
      .select()
      .from(imports)
      .where(
        and(
          eq(imports.tenantId, tenantId),
          eq(imports.controllerId, controllerId),
          eq(imports.version, version),
        ),
      );
    return row;
  }

  /** Unterschiedliche Nummern in einem SQL-Aufruf setzen. Das WHERE prüft jede Vorschauversion. */
  async updateNumbers(
    tx: TenantTx,
    ctx: TenantContext,
    controllerId: string,
    entries: ReadonlyArray<InstanceAssignment>,
    current: ReadonlyMap<string, ObjectVersion>,
  ) {
    const changes = entries.filter((a) => a.previous !== a.instanceNumber);
    if (changes.length === 0) {
      return true;
    }
    const values = changes.map((a) => ({
      uid: a.objectId,
      expected: current.get(a.objectId)?.version,
      proposed: a.instanceNumber,
    }));
    const result = await tx
      .update(objects)
      .set({
        instanceNumber: sql`v.proposed`,
        version: sql`${objects.version}+1`,
        updatedAt: sql`now()`,
        ...changeStamp(ctx.userId),
      })
      .from(
        sql`jsonb_to_recordset(${JSON.stringify(values)}::jsonb) as v(uid uuid, expected int, proposed int)`,
      )
      .where(
        and(
          eq(objects.tenantId, ctx.tenantId),
          eq(objects.controllerId, controllerId),
          sql`${objects.id}=v.uid and ${objects.version}=v.expected`,
        ),
      )
      .returning({ id: objects.id });
    if (result.length !== changes.length) {
      return false;
    }
    await recordObjectAudit(
      tx,
      { tenantId: ctx.tenantId, actorId: ctx.userId },
      changes.map((a) => ({
        objectId: a.objectId,
        operation: "update",
        oldValues: { instanceNumber: a.previous },
        newValues: { instanceNumber: a.instanceNumber },
      })),
    );
    return true;
  }

  async save(
    tx: TenantTx,
    ctx: TenantContext,
    controllerId: string,
    entry: {
      version: number;
      deviceInstance: number;
      source: InstanceSource;
      checksum: string;
      assignments: ReadonlyArray<InstanceAssignment>;
    },
  ) {
    const [member] = await tx
      .select({ author: tenantMembers.displayName })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, ctx.tenantId), eq(tenantMembers.userId, ctx.userId)));
    if (!member) {
      return false;
    }
    const { deviceInstance, version, source, checksum, assignments } = entry;
    await tx.insert(imports).values({
      tenantId: ctx.tenantId,
      controllerId,
      deviceInstance,
      version,
      createdBy: ctx.userId,
      author: member.author,
      kind: source.kind,
      revision: source.revision,
      checksum,
      assignments,
    });
    await recordChange(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      entity: "bacnet_object",
      operation: "bulk-update",
      visibility: await visibilityOfController(tx, controllerId),
      scope: { controllerId, objects: String(assignments.length) },
      oldValues: undefined,
      newValues: { field: "instanceNumber", instanceImport: version, objects: assignments.length },
    });
    return true;
  }
}
