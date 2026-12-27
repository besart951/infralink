import { and, desc, eq } from "drizzle-orm";
import type { FunctionBlock, FunctionDefinition } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import { functionBlocks as blocks, tenantMembers } from "../db/schema/index.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
const blockFields = {
  id: blocks.id,
  familyId: blocks.familyId,
  version: blocks.version,
  definition: blocks.definition,
};

export class FunctionBlockRepository {
  async blocks(tx: TenantTx, tenantId: string, showAuthor = false) {
    const rows = await tx
      .select({ ...blockFields, at: blocks.createdAt, by: tenantMembers.displayName })
      .from(blocks)
      .leftJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, blocks.approvedBy)),
      )
      .where(eq(blocks.tenantId, tenantId))
      .orderBy(desc(blocks.createdAt), desc(blocks.version));
    return rows.map(({ at, by, ...block }) => ({
      ...block,
      approvedAt: at.toISOString(),
      approvedBy: showAuthor ? (by ?? "Ehemaliges Mitglied") : null,
    }));
  }
  async publish(
    tx: TenantTx,
    ctx: TenantContext,
    definition: FunctionDefinition,
    old?: FunctionBlock,
  ) {
    const { tenantId, userId } = ctx;
    const [block] = await tx
      .insert(blocks)
      .values({
        tenantId,
        definition,
        approvedBy: userId,
        familyId: old?.familyId,
        version: (old?.version ?? 0) + 1,
      })
      .onConflictDoNothing()
      .returning({ ...blockFields, createdAt: blocks.createdAt });
    if (block) {
      await recordChange(tx, {
        tenantId,
        actorId: userId,
        operation: "create",
        entity: "function_block",
        entityId: block.id,
        visibility: { kind: "tenant" },
        version: block.version,
        oldValues: old
          ? { definition: JSON.stringify(old.definition), version: old.version }
          : undefined,
        newValues: {
          definition: JSON.stringify(definition),
          familyId: block.familyId,
          name: definition.name,
          source: definition.source,
          version: block.version,
        },
      });
    }
    if (!block) {
      return undefined;
    }
    const { createdAt, ...data } = block;
    return { ...data, approvedAt: createdAt.toISOString(), approvedBy: null };
  }
}
