import { Injectable } from "@nestjs/common";
import { and, desc, eq, sql } from "drizzle-orm";
import type { EdeAssignment } from "@infralink/domain";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { DeliveryManifest } from "../db/schema/index.ts";
import { edeDeliveries as deliveries, edeApprovals as approvals } from "../db/schema/index.ts";
import { visibilityOfController } from "../db/visibility.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";

type Prepared = {
  readonly manifest: DeliveryManifest;
  readonly assignments: ReadonlyArray<EdeAssignment>;
  readonly archive: Buffer;
  readonly checksum: string;
};
type Actor = { readonly author: string; readonly createdAt: Date };
type Entry = Actor &
  Pick<Prepared, "manifest" | "checksum"> & {
    readonly version: number;
    readonly approval: Actor | null;
  };

function stamp(person: Actor) {
  return { author: person.author, createdAt: person.createdAt.toISOString() };
}
function header(row: Entry) {
  const { controller, deviceInstance, format, revision, files, count } = row.manifest;
  return {
    controller,
    deviceInstance,
    format,
    revision,
    files,
    count,
    version: row.version,
    checksum: row.checksum,
    ...stamp(row),
    approval: row.approval ? stamp(row.approval) : null,
  };
}
const join = and(
  eq(approvals.tenantId, deliveries.tenantId),
  eq(approvals.controllerId, deliveries.controllerId),
  eq(approvals.version, deliveries.version),
);
const fields = {
  version: deliveries.version,
  createdAt: deliveries.createdAt,
  author: deliveries.author,
  manifest: deliveries.manifest,
  checksum: deliveries.checksum,
  approval: { createdAt: approvals.createdAt, author: approvals.author },
};

function byVersion(tenantId: string, controllerId: string, version: number) {
  return and(
    eq(deliveries.tenantId, tenantId),
    eq(deliveries.controllerId, controllerId),
    eq(deliveries.version, version),
  );
}

@Injectable()
export class DeliveryRepository {
  async list(tx: TenantTx, tenantId: string, controllerId: string) {
    const rows = await tx
      .select(fields)
      .from(deliveries)
      .leftJoin(approvals, join)
      .where(and(eq(deliveries.tenantId, tenantId), eq(deliveries.controllerId, controllerId)))
      .orderBy(desc(deliveries.version));
    return rows.map(header);
  }

  async get(tx: TenantTx, tenantId: string, id: string, version: number) {
    const [row] = await tx
      .select(fields)
      .from(deliveries)
      .leftJoin(approvals, join)
      .where(byVersion(tenantId, id, version));
    return row ? header(row) : undefined;
  }

  /** Nur die gewünschte Seite aus der nummerierten Lieferung lesen. Kein Zugriff auf den aktuellen Objektbestand. */
  async details(
    tx: TenantTx,
    tenantId: string,
    id: string,
    version: number,
    offset: number,
    limit: number,
  ) {
    const [row] = await tx
      .select({
        ...fields,
        assignments: sql<Array<EdeAssignment>>`(
      select coalesce(jsonb_agg(entry.item order by entry.idx), '[]'::jsonb)
      from jsonb_array_elements(${deliveries.assignments}) with ordinality as entry(item,idx)
      where entry.idx > ${offset}::integer and entry.idx <= ${offset + limit}::integer)`,
      })
      .from(deliveries)
      .leftJoin(approvals, join)
      .where(byVersion(tenantId, id, version));
    return row
      ? {
          ...header(row),
          sources: row.manifest.sources,
          assignments: row.assignments.map((a) => ({
            objectName: a.objectName,
            type: a.type,
            instanceNumber: a.instanceNumber,
            stateTexts: a.stateTexts,
            unitCode: a.unitCode,
            importVersion: a.importVersion,
          })),
        }
      : undefined;
  }

  async file(tx: TenantTx, tenantId: string, id: string, version: number) {
    const [row] = await tx
      .select({
        manifest: deliveries.manifest,
        archive: deliveries.archive,
        checksum: deliveries.checksum,
      })
      .from(deliveries)
      .where(byVersion(tenantId, id, version));
    return row;
  }

  async prepare(
    tx: TenantTx,
    ctx: TenantContext,
    controllerId: string,
    author: string,
    version: number,
    packet: Prepared,
  ) {
    const [latest] = await tx
      .select({ version: deliveries.version })
      .from(deliveries)
      .where(and(eq(deliveries.tenantId, ctx.tenantId), eq(deliveries.controllerId, controllerId)))
      .orderBy(desc(deliveries.version))
      .limit(1);
    if ((latest?.version ?? 0) + 1 !== version) {
      return undefined;
    }
    const [row] = await tx
      .insert(deliveries)
      .values({
        ...packet,
        tenantId: ctx.tenantId,
        controllerId,
        createdBy: ctx.userId,
        author,
        version,
        revisionNumber: packet.manifest.revision?.number ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: deliveries.id, createdAt: deliveries.createdAt });
    if (!row) {
      return undefined;
    }
    await recordChange(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      entity: "ede_delivery",
      operation: "create",
      entityId: row.id,
      version,
      visibility: await visibilityOfController(tx, controllerId),
      oldValues: undefined,
      newValues: { controllerId, version, checksum: packet.checksum, count: packet.manifest.count },
    });
    return header({ ...packet, version, createdAt: row.createdAt, author, approval: null });
  }

  async approve(
    tx: TenantTx,
    ctx: TenantContext,
    controllerId: string,
    author: string,
    version: number,
    checksum: string,
  ) {
    const [row] = await tx
      .insert(approvals)
      .values({ tenantId: ctx.tenantId, controllerId, createdBy: ctx.userId, author, version })
      .onConflictDoNothing()
      .returning({ id: approvals.id, createdAt: approvals.createdAt });
    if (!row) {
      return undefined;
    }
    await recordChange(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      entity: "ede_approval",
      operation: "create",
      entityId: row.id,
      version,
      visibility: await visibilityOfController(tx, controllerId),
      oldValues: undefined,
      newValues: { controllerId, version, checksum },
    });
    return stamp({ ...row, author });
  }
}

export type DeliveryHeader = ReturnType<typeof header>;
