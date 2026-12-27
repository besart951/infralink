import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { AcceptanceRecord } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import {
  acceptanceEntries as log,
  tenantMembers as members,
  companies,
  projectMembers as assignment,
} from "../db/schema/index.ts";
import type { HandoverScope } from "../handovers/handovers.repository.ts";

function scope(key: HandoverScope) {
  return and(eq(log.tenantId, key.tenantId), eq(log.controllerId, key.controllerId));
}

export class AcceptanceRepository {
  async entries(tx: TenantTx, key: HandoverScope, allowed: Array<string>) {
    if (!allowed.length) {
      return [];
    }
    const rows = await tx
      .select()
      .from(log)
      .where(and(scope(key), inArray(log.handoverId, allowed)))
      .orderBy(asc(log.version));
    return rows.map((row) => ({
      version: row.version,
      by: row.createdBy,
      author: row.author,
      sourceId: row.handoverId,
      at: row.createdAt.toISOString(),
      record: row.record,
    }));
  }

  /** Nur die bei dieser SPS berechtigten Konten können eine Restarbeit übernehmen. */
  async team(tx: TenantTx, key: HandoverScope, write: boolean) {
    const { tenantId, projectId } = key;
    const query = () =>
      tx
        .select({
          id: members.userId,
          name: members.displayName,
          company: companies.name,
          type: companies.type,
        })
        .from(members)
        .innerJoin(
          companies,
          and(eq(companies.tenantId, tenantId), eq(companies.id, members.companyId)),
        );
    const owners = query()
      .where(and(eq(members.tenantId, tenantId), eq(companies.type, "owner")))
      .orderBy(asc(members.userId));
    const result = await (write ? owners.for("share") : owners);
    if (projectId) {
      const editors = query()
        .innerJoin(
          assignment,
          and(
            eq(assignment.tenantId, tenantId),
            eq(assignment.userId, members.userId),
            eq(assignment.projectId, projectId),
          ),
        )
        .where(and(eq(members.tenantId, tenantId), eq(assignment.access, "edit")))
        .orderBy(asc(members.userId));
      result.push(...(await (write ? editors.for("share") : editors)));
    }
    const accounts = [...new Map(result.map((p) => [p.id, p])).values()];
    return accounts.map((p) => ({
      id: p.id,
      name: p.name + " · " + p.company,
      owner: p.type === "owner",
    }));
  }

  /** Nur unter der exklusiven SPS-Sperre vergeben. Frühere Projekte teilen die Versionsfolge. */
  async append(
    tx: TenantTx,
    key: HandoverScope & { projectId: string },
    input: {
      sourceId: string;
      actorId: string;
      author: string;
      cabinetId: string;
      record: AcceptanceRecord;
    },
  ) {
    const { tenantId, controllerId, projectId } = key;
    const { record, sourceId, actorId, author, cabinetId } = input;
    const [last] = await tx
      .select({ version: log.version })
      .from(log)
      .where(scope(key))
      .orderBy(desc(log.version))
      .limit(1);
    const version = (last?.version ?? 0) + 1;
    const revisionNumber = record.kind === "receipt" ? record.revision : null;
    const [row] = await tx
      .insert(log)
      .values({
        tenantId,
        controllerId,
        handoverId: sourceId,
        createdBy: actorId,
        author,
        version,
        record,
        revisionNumber,
      })
      .onConflictDoNothing()
      .returning({ id: log.id });
    if (!row) {
      return null;
    }
    const fields = { controllerId, sourceId, version, revisionNumber, kind: record.kind };
    await recordChange(tx, {
      tenantId,
      actorId,
      projectId,
      visibility: { kind: "inspection", id: cabinetId, projectId },
      operation: "create",
      entity: "acceptance_entry",
      entityId: row.id,
      version,
      oldValues: undefined,
      newValues:
        record.kind === "defect"
          ? {
              ...fields,
              action: record.action,
              case: record.item.id,
              severity: record.item.severity,
              stage: record.item.stage,
              responsible: record.item.responsible?.id ?? null,
              due: record.item.due,
            }
          : fields,
    });
    return { version };
  }
}
