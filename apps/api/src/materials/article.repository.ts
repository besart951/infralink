import { and, desc, eq } from "drizzle-orm";
import type { Article, ArticleDefinition } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import { articles, tenantMembers } from "../db/schema/index.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
const articleFields = {
  id: articles.id,
  familyId: articles.familyId,
  version: articles.version,
  definition: articles.definition,
};

export class ArticleRepository {
  async articles(tx: TenantTx, tenantId: string, showAuthor = false) {
    const rows = await tx
      .select({ ...articleFields, at: articles.createdAt, by: tenantMembers.displayName })
      .from(articles)
      .leftJoin(
        tenantMembers,
        and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, articles.approvedBy)),
      )
      .where(eq(articles.tenantId, tenantId))
      .orderBy(desc(articles.createdAt), desc(articles.version), desc(articles.id));
    return rows.map(({ at, by, ...article }) => ({
      ...article,
      approvedAt: at.toISOString(),
      approvedBy: showAuthor ? (by ?? "Ehemaliges Mitglied") : null,
    }));
  }
  async publish(tx: TenantTx, ctx: TenantContext, definition: ArticleDefinition, old?: Article) {
    const { tenantId, userId } = ctx;
    const [article] = await tx
      .insert(articles)
      .values({
        tenantId,
        definition,
        approvedBy: userId,
        familyId: old?.familyId,
        version: (old?.version ?? 0) + 1,
      })
      .onConflictDoNothing()
      .returning({ ...articleFields, createdAt: articles.createdAt });
    if (article) {
      await recordChange(tx, {
        tenantId,
        actorId: userId,
        operation: "create",
        entity: "article",
        entityId: article.id,
        visibility: { kind: "tenant" },
        version: article.version,
        oldValues: old
          ? { definition: JSON.stringify(old.definition), version: old.version }
          : undefined,
        newValues: {
          definition: JSON.stringify(definition),
          familyId: article.familyId,
          number: definition.number,
          manufacturer: definition.manufacturer,
          version: article.version,
        },
      });
    }
    if (!article) {
      return undefined;
    }
    const { createdAt, ...data } = article;
    return { ...data, approvedAt: createdAt.toISOString(), approvedBy: null };
  }
}
