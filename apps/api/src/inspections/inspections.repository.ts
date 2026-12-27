import { and, asc, eq } from "drizzle-orm";
import type { InspectionAnswer, InspectionEntry } from "@infralink/domain";
import { inspectionRounds as rounds, inspectionPhotos as photos } from "../db/schema/index.ts";
import type { TenantTx } from "../db/database.ts";
import { recordChange } from "../db/change-log.ts";
import type { HandoverScope } from "../handovers/handovers.repository.ts";
import { projectIdentity } from "../db/project-identity.ts";

type Key = HandoverScope & { handoverId: string };
function scope({ tenantId, controllerId, handoverId }: Key) {
  return and(
    eq(rounds.tenantId, tenantId),
    eq(rounds.controllerId, controllerId),
    eq(rounds.handoverId, handoverId),
  );
}
type Round = typeof rounds.$inferSelect;
function meta(r: Round) {
  return {
    version: r.version,
    by: r.createdBy,
    author: r.author,
    at: r.createdAt.toISOString(),
    count: r.answers.length,
  };
}
export class InspectionsRepository {
  readonly identity = projectIdentity;
  async log(tx: TenantTx, key: Key) {
    const items = await tx.select().from(rounds).where(scope(key)).orderBy(asc(rounds.version));
    const entries: Array<InspectionEntry> = items.flatMap((r) =>
      r.answers.map((a) => ({
        ...a,
        version: r.version,
        at: r.createdAt.toISOString(),
        by: r.createdBy,
        author: r.author,
      })),
    );
    return { versions: items.map(meta), version: items.at(-1)?.version ?? 0, entries };
  }
  async photo(tx: TenantTx, key: Key, photoId: string) {
    const [photo] = await tx
      .select({ content: photos.content })
      .from(photos)
      .innerJoin(rounds, and(eq(photos.tenantId, rounds.tenantId), eq(photos.roundId, rounds.id)))
      .where(and(scope(key), eq(photos.tenantId, key.tenantId), eq(photos.id, photoId)));
    return photo?.content.toString("base64");
  }
  async append(
    tx: TenantTx,
    key: Key,
    cabinetId: string,
    author: string,
    actorId: string,
    version: number,
    answers: Array<InspectionAnswer>,
    images: Array<{ id: string; content: Buffer }>,
  ) {
    const { tenantId, controllerId, handoverId, projectId } = key;
    if (!projectId) {
      return null;
    }
    const [round] = await tx
      .insert(rounds)
      .values({ tenantId, controllerId, handoverId, createdBy: actorId, author, answers, version })
      .onConflictDoNothing()
      .returning();
    if (!round) {
      return null;
    }
    if (images.length) {
      await tx
        .insert(photos)
        .values(images.map((image) => ({ ...image, tenantId, roundId: round.id })));
    }
    await recordChange(tx, {
      tenantId,
      actorId,
      projectId,
      visibility: { kind: "inspection", id: cabinetId, projectId },
      operation: "create",
      entity: "inspection_round",
      entityId: round.id,
      version,
      oldValues: undefined,
      newValues: {
        controllerId,
        handoverId,
        version,
        answers: Object.fromEntries(answers.map((a) => [a.key, a.outcome])),
        photoCount: images.length,
      },
    });
    return meta(round);
  }
}
