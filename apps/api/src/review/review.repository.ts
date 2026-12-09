import type { ControllerStatus, DeviationConfirmation, RevisionSnapshot } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import type { SQL } from "drizzle-orm";
import { and, asc, desc, eq, inArray, isNull, max, or, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { Actor } from "../structure/actor.ts";
import {
  auditLog,
  authUsers,
  comments,
  controllerRevisions,
  deviationConfirmations,
} from "../db/schema/index.ts";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { visibilityOfController } from "../db/visibility.ts";

export type RevisionRow = typeof controllerRevisions.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;

/** Kommentar mit Namen der Personen für die Anzeige. */
export type CommentView = CommentRow & {
  readonly authorName: string;
  readonly resolvedByName: string | null;
};

/** Höchstens so viele Einträge pro Abfrage; die Oberfläche sagt, wenn es mehr gibt. */
export const HISTORY_LIMIT = 500;

export type HistoryEntry = {
  readonly id: number;
  readonly at: Date;
  readonly entity: string;
  readonly entityId: string | null;
  readonly operation: string;
  readonly actorName: string | null;
  readonly oldValues: AuditValues | null;
  readonly newValues: AuditValues | null;
};

/** Revisionen, Bestätigungen von Abweichungen, Kommentare und Historie (Pflichtenheft 4.7). */
@Injectable()
export class ReviewRepository {
  async revisions(tx: TenantTx, controllerId: string): Promise<ReadonlyArray<RevisionRow>> {
    return tx
      .select()
      .from(controllerRevisions)
      .where(eq(controllerRevisions.controllerId, controllerId))
      .orderBy(asc(controllerRevisions.number));
  }

  async revision(tx: TenantTx, id: string): Promise<RevisionRow | undefined> {
    const [row] = await tx.select().from(controllerRevisions).where(eq(controllerRevisions.id, id));
    return row;
  }

  /** Nächste Nummer pro Controller; gesperrt über den Controller, der den Übergang gerade schreibt. */
  async nextRevisionNumber(tx: TenantTx, controllerId: string): Promise<number> {
    const [row] = await tx
      .select({ last: max(controllerRevisions.number) })
      .from(controllerRevisions)
      .where(eq(controllerRevisions.controllerId, controllerId));
    return row?.last === null || row?.last === undefined ? 0 : row.last + 1;
  }

  async createRevision(
    tx: TenantTx,
    actor: Actor,
    values: {
      readonly controllerId: string;
      readonly number: number;
      readonly name: string;
      readonly status: ControllerStatus;
      readonly snapshot: RevisionSnapshot;
    },
  ): Promise<RevisionRow> {
    const [row] = await tx
      .insert(controllerRevisions)
      .values({ tenantId: actor.tenantId, createdBy: actor.actorId, ...values })
      .returning();
    if (row === undefined) {
      throw new Error("Revision nicht gespeichert");
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, values.controllerId),
      entity: "controller_revision",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: {
        controllerId: values.controllerId,
        name: values.name,
        status: values.status,
        objects: values.snapshot.objects.length,
      },
    });
    return row;
  }

  async confirmations(
    tx: TenantTx,
    objectIds: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<DeviationConfirmation>> {
    if (objectIds.length === 0) {
      return [];
    }
    const rows = await tx
      .select({
        objectId: deviationConfirmations.bacnetObjectId,
        field: deviationConfirmations.field,
        value: deviationConfirmations.value,
      })
      .from(deviationConfirmations)
      .where(inArray(deviationConfirmations.bacnetObjectId, [...objectIds]));
    return rows;
  }

  /** Bestätigungen setzen bzw. auf den aktuellen Wert erneuern (PR-18). */
  async confirm(
    tx: TenantTx,
    actor: Actor & { readonly actorId: string },
    controllerId: string,
    items: ReadonlyArray<DeviationConfirmation>,
  ): Promise<void> {
    for (const item of items) {
      await tx
        .insert(deviationConfirmations)
        .values({
          tenantId: actor.tenantId,
          bacnetObjectId: item.objectId,
          field: item.field,
          value: item.value,
          confirmedBy: actor.actorId,
        })
        .onConflictDoUpdate({
          target: [
            deviationConfirmations.tenantId,
            deviationConfirmations.bacnetObjectId,
            deviationConfirmations.field,
          ],
          set: { value: item.value, confirmedBy: actor.actorId, confirmedAt: sql`now()` },
        });
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, controllerId),
      entity: "deviation_confirmation",
      operation: "bulk-update",
      scope: { controllerId, confirmed: String(items.length) },
      oldValues: undefined,
      newValues: {
        confirmed: items.map((item) => `${item.objectId}:${item.field}`),
      },
    });
  }

  async comments(tx: TenantTx, controllerId: string): Promise<ReadonlyArray<CommentView>> {
    const resolver = sql<
      string | null
    >`(select name from auth_user where id = ${comments.resolvedBy})`;
    const rows = await tx
      .select({ comment: comments, authorName: authUsers.name, resolvedByName: resolver })
      .from(comments)
      .innerJoin(authUsers, eq(authUsers.id, comments.authorId))
      .where(eq(comments.controllerId, controllerId))
      .orderBy(desc(comments.createdAt));
    return rows.map((row) => ({
      ...row.comment,
      authorName: row.authorName,
      resolvedByName: row.resolvedByName,
    }));
  }

  async comment(tx: TenantTx, id: string): Promise<CommentRow | undefined> {
    const [row] = await tx.select().from(comments).where(eq(comments.id, id));
    return row;
  }

  async addComment(
    tx: TenantTx,
    actor: Actor & { readonly actorId: string },
    values: {
      readonly controllerId: string;
      readonly fieldDeviceId: string | null;
      readonly bacnetObjectId: string | null;
      readonly targetName: string;
      readonly text: string;
    },
  ): Promise<CommentRow> {
    const [row] = await tx
      .insert(comments)
      .values({ tenantId: actor.tenantId, authorId: actor.actorId, ...values })
      .returning();
    if (row === undefined) {
      throw new Error("Kommentar nicht gespeichert");
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, values.controllerId),
      entity: "comment",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: { target: values.targetName, text: values.text },
    });
    return row;
  }

  async setCommentStatus(
    tx: TenantTx,
    actor: Actor & { readonly actorId: string },
    before: CommentRow,
    expectedVersion: number,
    status: "open" | "done",
  ): Promise<CommentRow | undefined> {
    const [row] = await tx
      .update(comments)
      .set({
        status,
        resolvedBy: status === "done" ? actor.actorId : null,
        resolvedAt: status === "done" ? sql`now()` : null,
        version: sql`${comments.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(comments.id, before.id), eq(comments.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return undefined;
    }
    await recordChange(tx, {
      ...actor,
      visibility: await visibilityOfController(tx, row.controllerId),
      entity: "comment",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { status: before.status },
      newValues: { status: row.status },
    });
    return row;
  }

  /** Historie eines Controllers: Kopfdaten, Status, Revisionen, Kommentare, Feldgeräte, Massenänderungen. */
  async controllerHistory(
    tx: TenantTx,
    controllerId: string,
  ): Promise<ReadonlyArray<HistoryEntry>> {
    return this.history(
      tx,
      or(
        and(eq(auditLog.entity, "sps_controller"), eq(auditLog.entityId, controllerId)),
        and(
          eq(auditLog.entity, "controller_revision"),
          inArray(
            auditLog.entityId,
            tx
              .select({ id: controllerRevisions.id })
              .from(controllerRevisions)
              .where(eq(controllerRevisions.controllerId, controllerId)),
          ),
        ),
        and(
          eq(auditLog.entity, "comment"),
          inArray(
            auditLog.entityId,
            tx
              .select({ id: comments.id })
              .from(comments)
              .where(eq(comments.controllerId, controllerId)),
          ),
        ),
        // Auch gelöschte Feldgeräte bleiben in der Historie des Controllers.
        and(
          eq(auditLog.entity, "field_device"),
          or(
            sql`${auditLog.newValues} ->> 'controllerId' = ${controllerId}`,
            sql`${auditLog.oldValues} ->> 'controllerId' = ${controllerId}`,
            sql`${auditLog.entityId} in (select id from field_device where controller_id = ${controllerId})`,
          ),
        ),
        and(
          isNull(auditLog.entityId),
          sql`${auditLog.newValues} -> 'scope' ->> 'controllerId' = ${controllerId}`,
        ),
      ),
    );
  }

  /** Historie eines Feldgeräts samt seiner Objekte, auch entfernter (FA-704). */
  async deviceHistory(
    tx: TenantTx,
    fieldDeviceId: string,
    objectIds: ReadonlyArray<string>,
  ): Promise<ReadonlyArray<HistoryEntry>> {
    return this.history(
      tx,
      or(
        and(eq(auditLog.entity, "field_device"), eq(auditLog.entityId, fieldDeviceId)),
        and(
          eq(auditLog.entity, "bacnet_object"),
          or(
            objectIds.length === 0 ? undefined : inArray(auditLog.entityId, [...objectIds]),
            sql`${auditLog.oldValues} ->> 'fieldDeviceId' = ${fieldDeviceId}`,
          ),
        ),
      ),
    );
  }

  /** Vollständige Historie eines BACnet-Objekts (FA-704). */
  async objectHistory(tx: TenantTx, objectId: string): Promise<ReadonlyArray<HistoryEntry>> {
    return this.history(
      tx,
      and(eq(auditLog.entity, "bacnet_object"), eq(auditLog.entityId, objectId)),
    );
  }

  /** Neueste Einträge zuerst; begrenzt, damit eine lange Historie die Antwort nicht sprengt. */
  private async history(
    tx: TenantTx,
    condition: SQL | undefined,
  ): Promise<ReadonlyArray<HistoryEntry>> {
    return tx
      .select({
        id: auditLog.id,
        at: auditLog.at,
        entity: auditLog.entity,
        entityId: auditLog.entityId,
        operation: auditLog.operation,
        actorName: authUsers.name,
        oldValues: auditLog.oldValues,
        newValues: auditLog.newValues,
      })
      .from(auditLog)
      .leftJoin(authUsers, eq(authUsers.id, auditLog.actorId))
      .where(condition)
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(HISTORY_LIMIT);
  }
}
