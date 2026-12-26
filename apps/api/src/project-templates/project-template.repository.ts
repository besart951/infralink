import type { ProjectTemplate, Result, TemplateObject } from "@infralink/domain";
import { err, objectAddress, ok, sameTemplateObjects } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { fieldDevices, projectTemplateRevisions, projectTemplates } from "../db/schema/index.ts";
import { projectVisibility } from "../db/visibility.ts";
import type { Actor } from "../structure/actor.ts";

export type ProjectTemplateRow = typeof projectTemplates.$inferSelect;

export type ProjectTemplateValues = {
  readonly projectId: string;
  readonly pattern: string;
  readonly variant: number;
  readonly title: string;
  readonly category: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: string;
  readonly baseCatalogVersionId: string | null;
  readonly baseVersion: number | null;
  readonly objects: ReadonlyArray<TemplateObject>;
  readonly b4RequestId: string | null;
};

/** Fachobjekt aus der Zeile. */
export function toProjectTemplate(row: ProjectTemplateRow): ProjectTemplate {
  return {
    pattern: row.pattern,
    variant: row.variant,
    title: row.title,
    category: row.category,
    systemPart: row.systemPart,
    apparatus: row.apparatus,
    position: row.position,
    revision: row.revision,
    baseVersion: row.baseVersion ?? undefined,
    objects: row.objects,
  };
}

/** Audit: die Objekte als Adressen, der Rest als Felder (FA-704). */
function audit(row: ProjectTemplateRow): AuditValues {
  return {
    pattern: row.pattern,
    variant: row.variant,
    title: row.title,
    revision: row.revision,
    status: row.status,
    confirmedRevision: row.confirmedRevision,
    baseVersion: row.baseVersion,
    objects: row.objects.map((object) => objectAddress(object.type, object.address)),
  };
}

/** Projektvorlagen eines Projekts (FA-409 bis FA-413, ADR 0006). */
export class ProjectTemplateRepository {
  async listByProject(tx: TenantTx, projectId: string): Promise<ReadonlyArray<ProjectTemplateRow>> {
    return tx
      .select()
      .from(projectTemplates)
      .where(eq(projectTemplates.projectId, projectId))
      .orderBy(asc(projectTemplates.pattern), asc(projectTemplates.variant));
  }

  async find(tx: TenantTx, id: string): Promise<ProjectTemplateRow | undefined> {
    const [row] = await tx.select().from(projectTemplates).where(eq(projectTemplates.id, id));
    return row;
  }

  /** FA-806 · Eine fremde Projektvariante weder sperren noch deren Freigabestand offenlegen. */
  async planRelease(tx: TenantTx, projectId: string, id: string) {
    const [release] = await tx
      .select({
        status: projectTemplates.status,
        revision: projectTemplates.revision,
        confirmedRevision: projectTemplates.confirmedRevision,
      })
      .from(projectTemplates)
      .where(and(eq(projectTemplates.id, id), eq(projectTemplates.projectId, projectId)))
      .for("share");
    return release;
  }

  async findMany(
    tx: TenantTx,
    ids: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, ProjectTemplateRow>> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select()
      .from(projectTemplates)
      .where(inArray(projectTemplates.id, [...new Set(ids)]));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async variants(tx: TenantTx, projectId: string, pattern: string): Promise<ReadonlyArray<number>> {
    const rows = await tx
      .select({ variant: projectTemplates.variant })
      .from(projectTemplates)
      .where(and(eq(projectTemplates.projectId, projectId), eq(projectTemplates.pattern, pattern)));
    return rows.map((row) => row.variant);
  }

  /** Anzahl Feldgeräte pro Projektvorlage. */
  async usage(tx: TenantTx, ids: ReadonlyArray<string>): Promise<ReadonlyMap<string, number>> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await tx
      .select({ id: fieldDevices.projectTemplateId, count: sql<number>`count(*)::int` })
      .from(fieldDevices)
      .where(inArray(fieldDevices.projectTemplateId, [...ids]))
      .groupBy(fieldDevices.projectTemplateId);
    return new Map(rows.flatMap((row) => (row.id === null ? [] : [[row.id, row.count]])));
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: ProjectTemplateValues,
  ): Promise<Result<ProjectTemplateRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(projectTemplates)
        .values({
          tenantId: actor.tenantId,
          ...values,
          createdBy: actor.actorId ?? null,
        })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [row] = inserted.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await this.keepRevision(tx, row);
    await this.record(tx, actor, "create", undefined, row);
    return ok(row);
  }

  /** Inhalt ändern: neue Revision, Bestätigung wieder offen (PR-18, FA-412). */
  async update(
    tx: TenantTx,
    actor: Actor,
    before: ProjectTemplateRow,
    expectedVersion: number,
    values: {
      readonly title: string;
      readonly objects: ReadonlyArray<TemplateObject>;
      /** Neuere Basis übernommen (FA-413). */
      readonly base?: { readonly catalogVersionId: string; readonly version: number };
    },
  ): Promise<Result<ProjectTemplateRow, WriteError>> {
    const set: PgUpdateSetSource<typeof projectTemplates> = { title: values.title };
    // Nur geänderte Objekte ergeben eine neue Revision; ein neuer Titel macht keine Geräte veraltet.
    if (!sameTemplateObjects(values.objects, before.objects)) {
      set.objects = values.objects;
      set.revision = sql`${projectTemplates.revision} + 1`;
      set.status = "open";
      set.confirmedBy = null;
      set.confirmedAt = null;
      set.confirmedRevision = null;
    }
    if (values.base !== undefined) {
      set.baseCatalogVersionId = values.base.catalogVersionId;
      set.baseVersion = values.base.version;
    }
    return this.write(tx, actor, before, expectedVersion, set);
  }

  /** Bestätigen durch Bauherr/MTE (PR-18). */
  async confirm(
    tx: TenantTx,
    actor: Actor,
    before: ProjectTemplateRow,
    expectedVersion: number,
  ): Promise<Result<ProjectTemplateRow, WriteError>> {
    return this.write(tx, actor, before, expectedVersion, {
      status: "confirmed",
      confirmedBy: actor.actorId ?? null,
      confirmedAt: sql`now()`,
      confirmedRevision: before.revision,
    });
  }

  async remove(
    tx: TenantTx,
    actor: Actor,
    before: ProjectTemplateRow,
    expectedVersion: number,
  ): Promise<Result<undefined, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const deleted = await guarded(tx, (savepoint) =>
      savepoint
        .delete(projectTemplates)
        .where(
          and(eq(projectTemplates.id, before.id), eq(projectTemplates.version, expectedVersion)),
        )
        .returning({ id: projectTemplates.id }),
    );
    if (!deleted.ok) {
      return deleted;
    }
    if (deleted.value.length === 0) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await this.record(tx, actor, "delete", before, undefined);
    return ok(undefined);
  }

  private async write(
    tx: TenantTx,
    actor: Actor,
    before: ProjectTemplateRow,
    expectedVersion: number,
    set: PgUpdateSetSource<typeof projectTemplates>,
  ): Promise<Result<ProjectTemplateRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(projectTemplates)
        .set({ ...set, version: sql`${projectTemplates.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(eq(projectTemplates.id, before.id), eq(projectTemplates.version, expectedVersion)),
        )
        .returning(),
    );
    if (!updated.ok) {
      return updated;
    }
    const [row] = updated.value;
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    if (row.revision !== before.revision) {
      await this.keepRevision(tx, row);
    }
    await this.record(tx, actor, "update", before, row);
    return ok(row);
  }

  /** Stand einer Revision, aus der ein Feldgerät entstand (FA-405). */
  async revision(
    tx: TenantTx,
    projectTemplateId: string,
    revision: number,
  ): Promise<
    { readonly title: string; readonly objects: ReadonlyArray<TemplateObject> } | undefined
  > {
    const [row] = await tx
      .select({ title: projectTemplateRevisions.title, objects: projectTemplateRevisions.objects })
      .from(projectTemplateRevisions)
      .where(
        and(
          eq(projectTemplateRevisions.projectTemplateId, projectTemplateId),
          eq(projectTemplateRevisions.revision, revision),
        ),
      );
    return row;
  }

  private async keepRevision(tx: TenantTx, row: ProjectTemplateRow): Promise<void> {
    await tx.insert(projectTemplateRevisions).values({
      tenantId: row.tenantId,
      projectTemplateId: row.id,
      revision: row.revision,
      title: row.title,
      objects: row.objects,
    });
  }

  private async record(
    tx: TenantTx,
    actor: Actor,
    operation: "create" | "update" | "delete",
    before: ProjectTemplateRow | undefined,
    after: ProjectTemplateRow | undefined,
  ): Promise<void> {
    const row = after ?? before;
    if (row === undefined) {
      return;
    }
    await recordChange(tx, {
      ...actor,
      projectId: row.projectId,
      visibility: projectVisibility(row.projectId),
      entity: "project_template",
      entityId: row.id,
      operation,
      version: row.version,
      oldValues: before === undefined ? undefined : audit(before),
      newValues: after === undefined ? undefined : audit(after),
    });
  }
}
